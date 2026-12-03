import { readChest, readNextId } from "./chain";
import { openExposureStroops } from "./relay-policy";
import { refOf } from "./registry";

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

/** Ids of sets are holes in the chest list: get_chest answers ChestNotFound. */
const isMissing = (e: unknown) => /Error\(Contract,\s*#1\)|ChestNotFound/i.test((e as { message?: string })?.message ?? String(e));
/**
 * An archived (expired TTL) entry cannot be simulated until it is restored: simulateRead (lib/chain.ts) throws
 * "simulation returned no result" (restore-preamble response) or the RPC's own error mentioning the archived /
 * to-be-restored entry. It cannot be claimed in that state, so it is NOT counted as open (and must not make the
 * whole exposure unavailable forever).
 * (Anyone can restore it, so this can under-count; accepted, see docs/MAINNET-REGISTRY.md.)
 */
const isArchived = (e: unknown) => /simulation returned no result|archived|restor/i.test((e as { message?: string })?.message ?? String(e));

type Entry = ChestLite & { seen: number };
type Snap = { next: number; open: Map<number, Entry>; at: number; seq: number };

const CHUNK = 8;

/**
 * Exposure reader backed by a per-registry SNAPSHOT instead of a full scan per request:
 *  - remembers the last scanned id and the chests that are still open;
 *  - refreshes at most every `ttlMs`: re-reads open chests (round robin, at most `maxRereadPerRefresh`; a stale
 *    entry can only OVER-count, because chests only get emptied) plus new ids (at most `maxNewPerRefresh`);
 *  - if there are more new ids than one refresh may read, it keeps its progress and fails closed ("catching up")
 *    until it has seen every id, so a flood of create_set (which only bumps NextId) cannot hide funds nor
 *    make the work per request unbounded;
 *  - real read errors propagate (fail closed) and leave the previous snapshot untouched.
 * Concurrent callers share one refresh.
 */
export function createExposureReader(
  deps: ExposureDeps,
  o: { ttlMs?: number; maxNewPerRefresh?: number; maxRereadPerRefresh?: number; now?: () => number } = {},
) {
  const ttlMs = o.ttlMs ?? 60_000;
  const maxNew = o.maxNewPerRefresh ?? 500;
  const maxReread = o.maxRereadPerRefresh ?? 300;
  const now = o.now ?? Date.now;
  const snaps = new Map<string, Snap>();
  const inflight = new Map<string, Promise<Snap>>();

  const readMany = async (ids: number[]): Promise<Array<[number, ChestLite | null]>> => {
    const out: Array<[number, ChestLite | null]> = [];
    for (let i = 0; i < ids.length; i += CHUNK) {
      const part = ids.slice(i, i + CHUNK);
      const res = await Promise.all(
        part.map(async (id): Promise<[number, ChestLite | null]> => {
          try {
            return [id, await deps.readChest(id)];
          } catch (e) {
            if (isMissing(e) || isArchived(e)) return [id, null];
            throw e;
          }
        }),
      );
      out.push(...res);
    }
    return out;
  };

  const refresh = async (registryId: string): Promise<Snap> => {
    const prev = snaps.get(registryId) ?? { next: 1, open: new Map<number, Entry>(), at: 0, seq: 0 };
    const nextId = await deps.readNextId(registryId); // throws -> fail closed
    const seq = prev.seq + 1;
    const open = new Map(prev.open);
    const isOpen = (c: ChestLite) => !c.closed && c.claims < c.maxClaims;

    const reread = [...open.entries()]
      .sort((a, b) => a[1].seen - b[1].seen || a[0] - b[0])
      .slice(0, maxReread)
      .map(([id]) => id);
    for (const [id, c] of await readMany(reread)) {
      if (c && isOpen(c)) open.set(id, { ...c, seen: seq });
      else open.delete(id); // closed / exhausted / gone / archived
    }

    const last = Math.min(nextId - 1, prev.next - 1 + maxNew);
    const fresh: number[] = [];
    for (let id = prev.next; id <= last; id++) fresh.push(id);
    for (const [id, c] of await readMany(fresh)) if (c && isOpen(c)) open.set(id, { ...c, seen: seq });

    const caughtUp = last >= nextId - 1;
    const snap: Snap = { next: last + 1, open, at: caughtUp ? now() : 0, seq };
    snaps.set(registryId, snap);
    if (!caughtUp) throw new Error("exposure snapshot is catching up with the registry");
    return snap;
  };

  return async function read(registryId: string, nowSec = Math.floor(now() / 1000)): Promise<bigint> {
    let snap = snaps.get(registryId);
    if (!snap || snap.at === 0 || now() - snap.at >= ttlMs) {
      let p = inflight.get(registryId);
      if (!p) {
        p = refresh(registryId).finally(() => inflight.delete(registryId));
        inflight.set(registryId, p);
      }
      snap = await p;
    }
    return openExposureStroops([...snap.open.values()], nowSec);
  };
}

/** Process-wide reader used by the relayer (per serverless instance; a cold instance rebuilds the snapshot). */
export const readV2Exposure = createExposureReader(defaultDeps);
