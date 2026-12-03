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

export type ChestLite = { prize: bigint; maxClaims: number; claims: number; deadline: number; closed: boolean; fingerprintHex?: string };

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
  /** ms of the last refresh ATTEMPT (shared by all instances): debounces the background refresh. */
  refreshedAt?: number;
  /** keys of pending entries already matched to a chest that showed up on chain (so they are not counted twice). */
  matched?: string[];
};

export type PendingEntry = { at: number; funding: bigint; key: string; fingerprintHex?: string };

export interface ExposureStore {
  load(registryId: string): Promise<Stored | null>;
  save(registryId: string, s: Stored): Promise<void>;
  /** Unique key per entry (no overwrite race between instances). */
  addPending(registryId: string, p: Omit<PendingEntry, "key">): Promise<{ release: () => Promise<void> }>;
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
      m.set(id, { ...p, key: `m${id}` });
      return { release: async () => void m.delete(id) };
    },
    listPending: async (r) => [...(pend.get(r)?.values() ?? [])],
  };
}

/** The amount and time live in the file name, so listing the pending entries needs no per-file read. */
export const pendingPath = (registryId: string, at: number, funding: bigint, fingerprintHex: string | undefined, rand: string) =>
  `relay/exposure/${registryId}/pending/${at}-${funding}-${fingerprintHex ?? "x"}-${rand}.json`;
export function parsePendingPath(path: string): PendingEntry | null {
  const m = /\/pending\/(\d+)-(\d+)-([0-9a-f]{64}|x)-([0-9a-f]+)\.json$/.exec(path);
  return m ? { at: Number(m[1]), funding: BigInt(m[2]), fingerprintHex: m[3] === "x" ? undefined : m[3], key: m[4] } : null;
}

const blobToken = () => process.env.LOOT_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN;
const auth = () => (blobToken() ? { token: blobToken()! } : {});
const snapKey = (r: string) => `relay/exposure/${r}.json`;
const PENDING_KEEP_MS = 3_600_000;

/** Same private Blob store as the persistent limits and the chest metadata. */
export const blobExposureStore: ExposureStore = {
  async load(r) {
    // null ONLY for a real not-found (first ever snapshot). Any other failure throws: the reader fails closed instead of
    // rescanning from id 1 and overwriting a good snapshot with a partial one.
    let res: Awaited<ReturnType<typeof get>>;
    try {
      res = await get(snapKey(r), { access: "private", useCache: false, ...auth() });
    } catch (e) {
      if ((e as Error)?.name === "BlobNotFoundError") return null;
      throw e;
    }
    if (!res) return null;
    if (res.statusCode !== 200 || !res.stream) throw new Error(`exposure snapshot unreadable (status ${res.statusCode})`);
    return (await new Response(res.stream).json()) as Stored;
  },
  async save(r, s) {
    await put(snapKey(r), JSON.stringify(s), { access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: "application/json", ...auth() });
  },
  async addPending(r, p) {
    const res = await put(pendingPath(r, p.at, p.funding, p.fingerprintHex, randomBytes(6).toString("hex")), "{}", {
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
/** Few enough to read inside the request (<= 3 RPC rounds of CHUNK): ids the snapshot has not seen yet. */
const INLINE_MAX = 24;
type Read = ChestLite | "missing" | "archived" | "error";

/**
 * Exposure reader on a snapshot SHARED through `store` (so a cold serverless instance does not start from zero):
 *  - `read` answers from the stored snapshot. When it is older than `ttlMs`, still catching up, or has unseen ids and
 *    the last refresh attempt (shared through the store) is older than `refreshGapMs`, a refresh runs in the BACKGROUND
 *    (`schedule`, next/server `after`). Only when no snapshot exists yet does the first request refresh synchronously;
 *  - ids the snapshot has not looked at yet (unseen = NextId - next): up to INLINE_MAX of them are read inline
 *    (bounded) and persisted; ids that could not be read, or more unseen ids than that, count at `unseenStroops` EACH
 *    (a chest is at most 50 XLM) until read, so a flood of create_set can only make the soft stop stricter, never hide funds;
 *  - a refresh re-reads holes and open chests (round robin, at most `maxRereadPerRefresh`; a stale entry can only
 *    OVER-count) then at most `maxNewPerRefresh` new ids; progress is saved even when it did not catch up. A hole (id that
 *    read as missing: a set, or a lagging node) is dropped only when a re-read AFTER `holeWindowMs` still says missing;
 *  - real read errors in a refresh propagate (fail closed) and leave the stored snapshot untouched;
 *  - pending creations (approved, not yet visible on chain) are added until a chest with the same funding shows up
 *    (then they are matched, not counted twice) or a refresh made well after them reconciles with the chain.
 */
export function createExposureReader(
  deps: ExposureDeps,
  store: ExposureStore,
  o: {
    ttlMs?: number;
    refreshGapMs?: number;
    maxNewPerRefresh?: number;
    maxRereadPerRefresh?: number;
    holeWindowMs?: number;
    unseenStroops?: bigint;
    now?: () => number;
    schedule?: (fn: () => Promise<unknown>) => void;
  } = {},
) {
  const ttlMs = o.ttlMs ?? 60_000;
  const refreshGapMs = o.refreshGapMs ?? 8_000;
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
  const failedAt = new Map<string, number>();

  const readMany = async (ids: number[], tolerant = false): Promise<Array<[number, Read]>> => {
    const out: Array<[number, Read]> = [];
    for (let i = 0; i < ids.length; i += CHUNK) {
      const res = await Promise.all(
        ids.slice(i, i + CHUNK).map(async (id): Promise<[number, Read]> => {
          try {
            return [id, await deps.readChest(id)];
          } catch (e) {
            if (isMissing(e)) return [id, "missing"];
            if (isArchived(e)) return [id, "archived"];
            if (tolerant) return [id, "error"];
            throw e;
          }
        }),
      );
      out.push(...res);
    }
    return out;
  };

  const isOpen = (c: ChestLite) => !c.closed && c.claims < c.maxClaims;
  const keep = (open: Record<string, StoredChest>, id: number, c: ChestLite, seq: number) => {
    if (isOpen(c)) open[String(id)] = { prize: c.prize.toString(), maxClaims: c.maxClaims, claims: c.claims, deadline: c.deadline, seen: seq };
    else delete open[String(id)];
  };
  /**
   * A newly discovered chest consumes the pending entry with the same FINGERPRINT (it carried its funding already).
   * Without a fingerprint on either side nothing is matched: the pending entry keeps counting until a refresh reconciles it.
   */
  const absorb = (snap: Stored, found: Array<string | undefined>, pending: PendingEntry[], t: number) => {
    const matched = new Set(snap.matched ?? []);
    for (const fp of found) {
      if (!fp) continue;
      const p = pending.find((x) => !matched.has(x.key) && x.fingerprintHex === fp && x.at <= t);
      if (p) matched.add(p.key);
    }
    const live = new Set(pending.map((x) => x.key));
    snap.matched = [...matched].filter((k) => live.has(k));
  };

  const refreshNow = async (registryId: string): Promise<Stored> => {
    const prev = (await store.load(registryId)) ?? { next: 1, open: {}, holes: {}, seq: 0, updatedAt: 0 };
    const nextId = await deps.readNextId(registryId); // throws -> fail closed
    const t = now();
    const seq = prev.seq + 1;
    const open: Record<string, StoredChest> = { ...prev.open };
    const holes: Record<string, number> = { ...prev.holes };

    // holes first (cheap to be wrong about), then the least recently read open chests
    const holeIds = Object.keys(holes).map(Number);
    const openIds = Object.entries(open)
      .sort((a, b) => a[1].seen - b[1].seen || Number(a[0]) - Number(b[0]))
      .map(([id]) => Number(id));
    const found: Array<string | undefined> = [];
    // holes are capped at a third of the budget so a create_set flood cannot starve the re-read of open chests
    const holeCap = Math.max(1, Math.floor(maxReread / 3));
    for (const [id, r] of await readMany([...holeIds.slice(0, holeCap), ...openIds].slice(0, maxReread))) {
      if (r === "missing") {
        // re-read AFTER the window and still missing: it really is a set. Before that it stays a hole.
        if (String(id) in holes && t - holes[String(id)] >= holeWindowMs) delete holes[String(id)];
        continue;
      }
      const wasHole = String(id) in holes;
      delete holes[String(id)];
      if (r === "archived" || r === "error") delete open[String(id)];
      else {
        keep(open, id, r, seq);
        if (wasHole && isOpen(r)) found.push(r.fingerprintHex);
      }
    }

    const last = Math.min(nextId - 1, prev.next - 1 + maxNew);
    const fresh: number[] = [];
    for (let id = prev.next; id <= last; id++) fresh.push(id);
    for (const [id, r] of await readMany(fresh)) {
      if (r === "missing") holes[String(id)] = t;
      else if (r !== "archived" && r !== "error") {
        keep(open, id, r, seq);
        if (isOpen(r)) found.push(r.fingerprintHex);
      }
    }

    const snap: Stored = { next: last + 1, open, holes, seq, updatedAt: last >= nextId - 1 ? t : 0, refreshedAt: t, matched: prev.matched ?? [] };
    absorb(snap, found, await store.listPending(registryId), t);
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
      failedAt.set(registryId, now()); // short in-memory backoff: do not retry on every request while it keeps failing
      console.error("exposure refresh failed", (e as Error)?.message);
    }
  };

  return {
    /**
     * Open exposure (stroops) of registry `registryId`: open chests + pending (not yet matched) + unread ids x 50 XLM.
     * Throws if it cannot be known.
     */
    async read(registryId: string, nowSec = Math.floor(now() / 1000)): Promise<bigint> {
      const nextId = await deps.readNextId(registryId);
      let snap = await store.load(registryId);
      if (!snap) snap = await refresh(registryId); // first ever request: one bounded synchronous refresh
      const pending = await store.listPending(registryId);
      const t = now();
      let unread = Math.max(0, nextId - snap.next);
      const hadUnseen = unread > 0;

      if (unread > 0 && unread <= INLINE_MAX) {
        // few new ids: read them now so they are counted exactly (and persist the result for every instance)
        const ids = Array.from({ length: unread }, (_, i) => snap!.next + i);
        const local: Stored = { ...snap, open: { ...snap.open }, holes: { ...snap.holes } };
        const found: Array<string | undefined> = [];
        let advance = snap.next;
        let stillContiguous = true;
        let failed = 0;
        for (const [id, r] of await readMany(ids, true)) {
          if (r === "error") {
            stillContiguous = false;
            failed++;
            continue;
          }
          if (r === "missing") local.holes[String(id)] = t;
          else if (r !== "archived") {
            keep(local.open, id, r, local.seq);
            if (isOpen(r)) found.push(r.fingerprintHex);
          }
          if (stillContiguous) advance = id + 1;
        }
        local.next = advance;
        absorb(local, found, pending, t);
        await store.save(registryId, local).catch((e) => console.error("exposure save failed", (e as Error)?.message));
        snap = local;
        unread = failed;
      }

      const stale = snap.updatedAt === 0 || t - snap.updatedAt >= ttlMs;
      const debounced = hadUnseen && t - (snap.refreshedAt ?? 0) >= refreshGapMs;
      const backingOff = t - (failedAt.get(registryId) ?? 0) < refreshGapMs;
      if ((stale || debounced) && !backingOff) schedule(() => catchUp(registryId));

      const chests = Object.values(snap.open).map((c) => ({ prize: BigInt(c.prize), maxClaims: c.maxClaims, claims: c.claims, deadline: c.deadline, closed: false }));
      let total = openExposureStroops(chests, nowSec);
      const matched = new Set(snap.matched ?? []);
      for (const p of pending) {
        if (matched.has(p.key)) continue;
        if (t - p.at < PENDING_MAX_MS && snap.updatedAt < p.at + PENDING_RECONCILE_MS) total += p.funding;
      }
      return total + BigInt(unread) * unseenStroops;
    },
    /** Record an approved creation so checks inside the TTL window see it. `release` when the relayed tx fails. */
    notePending(registryId: string, funding: bigint, fingerprintHex?: string) {
      return store.addPending(registryId, { at: now(), funding, fingerprintHex });
    },
  };
}

/** Process-wide reader used by the relayer; the snapshot itself lives in Blob, shared by all instances. */
export const v2Exposure = createExposureReader(defaultDeps, blobExposureStore);
