import { randomBytes } from "node:crypto";
import { after } from "next/server";
import { del, get, list, put } from "@vercel/blob";
import { readChest, readNextId } from "./chain";
import { openExposureStroops } from "./relay-policy";
import { MAX_TOTAL_FUNDING_XLM, refOf } from "./registry";

/** Mainnet soft stop on open funds in registry v2 (see checkExposure in relay-policy). Default 1000 XLM. */
export const DEFAULT_MAX_EXPOSURE_XLM = 1000;

/** RELAY_MAX_EXPOSURE_XLM_MAINNET (XLM, may have decimals) -> stroops; invalid or missing = default. */
export function exposureLimitStroops(): bigint {
  const n = Number((process.env.RELAY_MAX_EXPOSURE_XLM_MAINNET ?? "").trim());
  const xlm = Number.isFinite(n) && n > 0 ? n : DEFAULT_MAX_EXPOSURE_XLM;
  return BigInt(Math.round(xlm * 1e7));
}

export type ChestLite = { prize: bigint; maxClaims: number; claims: number; deadline: number; closed: boolean };

export type ExposureDeps = {
  readNextId: (registryId: string) => Promise<number>;
  /** `get_chest` by LOCAL id of the registry v2. Throws on any failure. */
  readChest: (id: number) => Promise<ChestLite>;
};

const defaultDeps: ExposureDeps = {
  readNextId,
  readChest: (id) => readChest(refOf(2, id)),
};

/** Ids of sets are holes in the chest list: get_chest answers ChestNotFound (a lagging RPC answers it too: see holes). */
const isMissing = (e: unknown) => /Error\(Contract,\s*#1\)|ChestNotFound/i.test((e as { message?: string })?.message ?? String(e));
/**
 * An archived (expired TTL) entry cannot be simulated until it is restored: simulateRead (lib/chain.ts) throws
 * "simulation returned no result" (restore-preamble response) or the RPC's own error mentioning the archived /
 * to-be-restored entry. It cannot be claimed in that state, so it is NOT counted as open (and must not make the
 * whole exposure unavailable forever). Anyone can restore it, so this can under-count; accepted limit.
 */
const isArchived = (e: unknown) => /simulation returned no result|archived|restor/i.test((e as { message?: string })?.message ?? String(e));

// ---------- stored snapshot (shared by every instance through the Blob store) ----------

export type StoredChest = { prize: string; maxClaims: number; claims: number; deadline: number; seen: number };
export type Stored = {
  /** Next id to scan: every id below it has been looked at. */
  next: number;
  open: Record<string, StoredChest>;
  /** ids that read as missing (a set, or a node that lags behind): re-read until `holeWindowMs` has passed. id -> first seen missing (ms). */
  holes: Record<string, number>;
  seq: number;
  /** ms of the last COMPLETE refresh; 0 = still catching up (always stale). */
  updatedAt: number;
};

export type PendingEntry = { at: number; funding: bigint };

export interface ExposureStore {
  load(registryId: string): Promise<Stored | null>;
  save(registryId: string, s: Stored): Promise<void>;
  /** Unique key per entry (no overwrite race between instances). */
  addPending(registryId: string, p: PendingEntry): Promise<{ release: () => Promise<void> }>;
  listPending(registryId: string): Promise<PendingEntry[]>;
}

/** In-memory store (tests, local dev without Blob). */
export function memoryExposureStore(): ExposureStore {
  const snaps = new Map<string, Stored>();
  const pend = new Map<string, Map<number, PendingEntry>>();
  let n = 0;
  return {
    load: async (r) => (snaps.has(r) ? structuredClone(snaps.get(r)!) : null),
    save: async (r, s) => void snaps.set(r, structuredClone(s)),
    addPending: async (r, p) => {
      const m = pend.get(r) ?? new Map<number, PendingEntry>();
      pend.set(r, m);
      const id = ++n;
      m.set(id, p);
      return { release: async () => void m.delete(id) };
    },
    listPending: async (r) => [...(pend.get(r)?.values() ?? [])],
  };
}

/** The amount and time live in the file name, so listing the pending entries needs no per-file read. */
export const pendingPath = (registryId: string, at: number, funding: bigint, rand: string) =>
  `relay/exposure/${registryId}/pending/${at}-${funding}-${rand}.json`;
export function parsePendingPath(path: string): PendingEntry | null {
  const m = /\/pending\/(\d+)-(\d+)-[0-9a-f]+\.json$/.exec(path);
  return m ? { at: Number(m[1]), funding: BigInt(m[2]) } : null;
}

const blobToken = () => process.env.LOOT_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN;
const auth = () => (blobToken() ? { token: blobToken()! } : {});
const snapKey = (r: string) => `relay/exposure/${r}.json`;
const PENDING_KEEP_MS = 3_600_000;

/** Same private Blob store as the persistent limits and the chest metadata. */
export const blobExposureStore: ExposureStore = {
  async load(r) {
    const res = await get(snapKey(r), { access: "private", useCache: false, ...auth() }).catch(() => null);
    if (!res || res.statusCode !== 200) return null; // not written yet (a store outage shows up on save / pending)
    return (await new Response(res.stream).json()) as Stored;
  },
  async save(r, s) {
    await put(snapKey(r), JSON.stringify(s), { access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: "application/json", ...auth() });
  },
  async addPending(r, p) {
    const res = await put(pendingPath(r, p.at, p.funding, randomBytes(6).toString("hex")), "{}", {
      access: "private",
      addRandomSuffix: false,
      contentType: "application/json",
      ...auth(),
    });
    return { release: async () => void (await del(res.url, auth()).catch(() => undefined)) };
  },
  async listPending(r) {
    const page = await list({ prefix: `relay/exposure/${r}/pending/`, limit: 999, ...auth() });
    const out: PendingEntry[] = [];
    const stale: string[] = [];
    for (const b of page.blobs) {
      const p = parsePendingPath(b.pathname);
      if (!p) continue;
      if (Date.now() - p.at > PENDING_KEEP_MS) stale.push(b.url);
      else out.push(p);
    }
    if (stale.length) void del(stale, auth()).catch(() => undefined);
    return out;
  },
};

// ---------- reader ----------

const CHUNK = 8;
type Read = ChestLite | "missing" | "archived";

/**
 * Exposure reader on a snapshot SHARED through `store` (so a cold serverless instance does not start from zero):
 *  - `read` answers from the stored snapshot. When it is older than `ttlMs` it is refreshed in the BACKGROUND
 *    (`schedule`, next/server `after`), never in the request. Only when no snapshot exists yet does the first
 *    request do one bounded synchronous refresh;
 *  - ids the snapshot has not looked at yet (unseen = NextId - next) are counted at `unseenStroops` EACH (a chest is
 *    at most 50 XLM) until they are read, so a flood of create_set, or a stale snapshot, can only make the soft stop
 *    stricter, never hide funds. With the default limit that is the "fail closed" case;
 *  - a refresh re-reads open chests (round robin, at most `maxRereadPerRefresh`; a stale entry can only OVER-count) and
 *    holes (missing ids, for `holeWindowMs`, because a lagging RPC answers ChestNotFound for a chest that exists),
 *    then at most `maxNewPerRefresh` new ids; progress is saved even when it did not catch up;
 *  - real read errors propagate (fail closed) and leave the stored snapshot untouched;
 *  - pending creations (approved, not yet visible on chain) are added until a refresh made well after them
 *    reconciles with the chain state.
 */
export function createExposureReader(
  deps: ExposureDeps,
  store: ExposureStore,
  o: {
    ttlMs?: number;
    maxNewPerRefresh?: number;
    maxRereadPerRefresh?: number;
    holeWindowMs?: number;
    unseenStroops?: bigint;
    now?: () => number;
    schedule?: (fn: () => Promise<unknown>) => void;
  } = {},
) {
  const ttlMs = o.ttlMs ?? 60_000;
  const maxNew = o.maxNewPerRefresh ?? 500;
  const maxReread = o.maxRereadPerRefresh ?? 300;
  const holeWindowMs = o.holeWindowMs ?? 600_000;
  const unseenStroops = o.unseenStroops ?? BigInt(MAX_TOTAL_FUNDING_XLM) * BigInt(1e7);
  const now = o.now ?? Date.now;
  const schedule =
    o.schedule ??
    ((fn) => {
      try {
        after(fn);
      } catch {
        void fn().catch(() => undefined); // outside a request (scripts)
      }
    });
  const PENDING_RECONCILE_MS = 90_000;
  const PENDING_MAX_MS = 600_000;
  const inflight = new Map<string, Promise<Stored>>();

  const readMany = async (ids: number[]): Promise<Array<[number, Read]>> => {
    const out: Array<[number, Read]> = [];
    for (let i = 0; i < ids.length; i += CHUNK) {
      const res = await Promise.all(
        ids.slice(i, i + CHUNK).map(async (id): Promise<[number, Read]> => {
          try {
            return [id, await deps.readChest(id)];
          } catch (e) {
            if (isMissing(e)) return [id, "missing"];
            if (isArchived(e)) return [id, "archived"];
            throw e;
          }
        }),
      );
      out.push(...res);
    }
    return out;
  };

  const refreshNow = async (registryId: string): Promise<Stored> => {
    const prev = (await store.load(registryId)) ?? { next: 1, open: {}, holes: {}, seq: 0, updatedAt: 0 };
    const nextId = await deps.readNextId(registryId); // throws -> fail closed
    const t = now();
    const seq = prev.seq + 1;
    const open: Record<string, StoredChest> = { ...prev.open };
    const holes: Record<string, number> = {};
    for (const [id, at] of Object.entries(prev.holes)) if (t - at < holeWindowMs) holes[id] = at; // older holes are sets for good
    const isOpen = (c: ChestLite) => !c.closed && c.claims < c.maxClaims;
    const keep = (id: number, c: ChestLite) => {
      if (isOpen(c)) open[String(id)] = { prize: c.prize.toString(), maxClaims: c.maxClaims, claims: c.claims, deadline: c.deadline, seen: seq };
      else delete open[String(id)];
    };

    // holes first (cheap to be wrong about), then the least recently read open chests
    const holeIds = Object.keys(holes).map(Number);
    const openIds = Object.entries(open)
      .sort((a, b) => a[1].seen - b[1].seen || Number(a[0]) - Number(b[0]))
      .map(([id]) => Number(id));
    const reread = [...holeIds, ...openIds].slice(0, maxReread);
    for (const [id, r] of await readMany(reread)) {
      if (r === "missing") continue; // stays a hole (or a closed set) until the window passes
      delete holes[String(id)];
      if (r === "archived") delete open[String(id)];
      else keep(id, r);
    }

    const last = Math.min(nextId - 1, prev.next - 1 + maxNew);
    const fresh: number[] = [];
    for (let id = prev.next; id <= last; id++) fresh.push(id);
    for (const [id, r] of await readMany(fresh)) {
      if (r === "missing") holes[String(id)] = t;
      else if (r !== "archived") keep(id, r);
    }

    const snap: Stored = { next: last + 1, open, holes, seq, updatedAt: last >= nextId - 1 ? t : 0 };
    await store.save(registryId, snap);
    return snap;
  };
  const refresh = (registryId: string) => {
    let p = inflight.get(registryId);
    if (!p) {
      p = refreshNow(registryId).finally(() => inflight.delete(registryId));
      inflight.set(registryId, p);
    }
    return p;
  };

  /** Background job: refresh until the snapshot has seen every id (bounded number of rounds; errors are logged, not thrown). */
  const catchUp = async (registryId: string) => {
    try {
      for (let i = 0; i < 20; i++) if ((await refresh(registryId)).updatedAt !== 0) return;
    } catch (e) {
      console.error("exposure refresh failed", (e as Error)?.message);
    }
  };

  return {
    /** Open exposure (stroops) of registry `registryId`: open chests + pending + unseen ids x 50 XLM. Throws if it cannot be known. */
    async read(registryId: string, nowSec = Math.floor(now() / 1000)): Promise<bigint> {
      const nextId = await deps.readNextId(registryId);
      let snap = await store.load(registryId);
      if (!snap) snap = await refresh(registryId); // first ever request: one bounded synchronous refresh
      if (snap.updatedAt === 0 || now() - snap.updatedAt >= ttlMs) schedule(() => catchUp(registryId)); // stale or still catching up
      const pending = await store.listPending(registryId);
      const t = now();
      const chests = Object.values(snap.open).map((c) => ({ prize: BigInt(c.prize), maxClaims: c.maxClaims, claims: c.claims, deadline: c.deadline, closed: false }));
      let total = openExposureStroops(chests, nowSec);
      for (const p of pending) if (t - p.at < PENDING_MAX_MS && snap.updatedAt < p.at + PENDING_RECONCILE_MS) total += p.funding;
      return total + BigInt(Math.max(0, nextId - snap.next)) * unseenStroops;
    },
    /** Record an approved creation so checks inside the TTL window see it. `release` when the relayed tx fails. */
    notePending(registryId: string, funding: bigint) {
      return store.addPending(registryId, { at: now(), funding });
    },
  };
}

/** Process-wide reader used by the relayer; the snapshot itself lives in Blob, shared by all instances. */
export const v2Exposure = createExposureReader(defaultDeps, blobExposureStore);
