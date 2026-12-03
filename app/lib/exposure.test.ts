import { describe, expect, it } from "vitest";
import { createExposureReader, memoryExposureStore, parsePendingPath, pendingPath, type ChestLite } from "./exposure";

const XLM = (n: number) => BigInt(Math.round(n * 1e7));
const NOW_SEC = 1_800_000_000;
const REG = "CREG";

/** Fake chain: `chests` by local id (undefined = missing), `next` = registry NextId. */
function fakeChain() {
  const chests = new Map<number, ChestLite | "archived" | "error">();
  const st = { next: 1, reads: [] as number[], nextReads: 0, failNext: false };
  const deps = {
    readNextId: async () => {
      st.nextReads++;
      if (st.failNext) throw new Error("rpc down");
      return st.next;
    },
    readChest: async (id: number): Promise<ChestLite> => {
      st.reads.push(id);
      const c = chests.get(id);
      if (c === undefined) throw new Error("HostError: Error(Contract, #1)"); // ChestNotFound
      if (c === "archived") throw new Error(id % 2 ? "simulation returned no result" : "HostError: entry is archived, restore it first");
      if (c === "error") throw new Error("rpc down");
      return { ...c };
    },
  };
  const open = (prize: number, maxClaims = 1, claims = 0, over: Partial<ChestLite> = {}): ChestLite => ({
    prize: XLM(prize),
    maxClaims,
    claims,
    deadline: NOW_SEC + 1000,
    closed: false,
    ...over,
  });
  return { chests, st, deps, open };
}

/** Fake clock + a scheduler that just records the background jobs (flush runs them, like after()). */
function env() {
  const t = { now: 1_000_000 };
  const jobs: Array<() => Promise<unknown>> = [];
  return {
    t,
    now: () => t.now,
    schedule: (fn: () => Promise<unknown>) => void jobs.push(fn),
    jobs,
    flush: async () => {
      while (jobs.length) await jobs.shift()!();
    },
  };
}

const make = (f: ReturnType<typeof fakeChain>, e: ReturnType<typeof env>, o: Record<string, number> = {}, store = memoryExposureStore()) => ({
  store,
  r: createExposureReader(f.deps, store, { now: e.now, schedule: e.schedule, ...o }),
});

describe("exposure snapshot reader", () => {
  it("first read (no stored snapshot) scans synchronously; sets are holes; sums open prize x remaining", async () => {
    const f = fakeChain();
    f.chests.set(1, f.open(10, 5, 2)); // 30
    f.chests.set(3, f.open(1, 2)); // 2
    f.st.next = 4; // id 2 is a set
    const { r } = make(f, env());
    expect(await r.read(REG, NOW_SEC)).toBe(XLM(32));
    expect(f.st.reads.sort()).toEqual([1, 2, 3]);
  });

  it("within the TTL only NextId is read (no chest reads, no refresh scheduled)", async () => {
    const f = fakeChain();
    f.chests.set(1, f.open(10));
    f.st.next = 2;
    const e = env();
    const { r } = make(f, e, { ttlMs: 60_000 });
    await r.read(REG, NOW_SEC);
    f.st.reads.length = 0;
    expect(await r.read(REG, NOW_SEC)).toBe(XLM(10));
    expect(f.st.reads).toEqual([]);
    expect(e.jobs.length).toBe(0);
  });

  it("COLD INSTANCE: a new reader with the shared stored snapshot answers without scanning", async () => {
    const f = fakeChain();
    for (let i = 1; i <= 30; i++) f.chests.set(i, f.open(1));
    f.st.next = 31;
    const e = env();
    const warm = make(f, e, { maxNewPerRefresh: 500 });
    expect(await warm.r.read(REG, NOW_SEC)).toBe(XLM(30));
    f.st.reads.length = 0;
    const cold = make(f, e, {}, warm.store); // new instance, same Blob
    expect(await cold.r.read(REG, NOW_SEC)).toBe(XLM(30));
    expect(f.st.reads).toEqual([]);
  });

  it("stale stored snapshot: the few unseen ids are read inline (exact, persisted) and a refresh runs in the background", async () => {
    const f = fakeChain();
    f.chests.set(1, f.open(10));
    f.st.next = 2;
    const e = env();
    const { r, store } = make(f, e, { ttlMs: 60_000 });
    await r.read(REG, NOW_SEC);
    // 2 new ids appear (one is a 5 XLM chest, one a set), and the TTL passes
    f.chests.set(2, f.open(5));
    f.st.next = 4;
    e.t.now += 61_000;
    f.st.reads.length = 0;
    expect(await r.read(REG, NOW_SEC)).toBe(XLM(15)); // exact: no 50 XLM penalty for ids that were read
    expect(f.st.reads.sort()).toEqual([2, 3]); // only the unseen ids, inline
    expect((await store.load(REG))?.next).toBe(4); // persisted for every instance
    expect(e.jobs.length).toBe(1);
    await e.flush();
    expect(f.st.reads.filter((x) => x === 1).length).toBe(1); // the background refresh re-reads open chest 1
  });

  it("inline read: ids that cannot be read right now stay counted at 50 XLM, the rest are exact", async () => {
    const f = fakeChain();
    f.st.next = 1;
    const e = env();
    const { r } = make(f, e, { ttlMs: 60_000 });
    await r.read(REG, NOW_SEC);
    f.chests.set(1, f.open(5));
    f.chests.set(2, "error");
    f.chests.set(3, f.open(2));
    f.st.next = 4;
    expect(await r.read(REG, NOW_SEC)).toBe(XLM(5) + XLM(2) + XLM(50));
  });

  it("a fresh snapshot with unseen ids schedules a debounced background refresh (not only on TTL expiry)", async () => {
    const f = fakeChain();
    f.st.next = 1;
    const e = env();
    const { r } = make(f, e, { ttlMs: 60_000, refreshGapMs: 10_000 });
    await r.read(REG, NOW_SEC);
    f.chests.set(1, f.open(3));
    f.st.next = 2;
    e.t.now += 11_000; // well inside the TTL, past the gap
    await r.read(REG, NOW_SEC);
    expect(e.jobs.length).toBe(1);
    await e.flush();
    // another new id right away: inside the gap, no second refresh
    f.chests.set(2, f.open(3));
    f.st.next = 3;
    e.t.now += 2_000;
    expect(await r.read(REG, NOW_SEC)).toBe(XLM(6));
    expect(e.jobs.length).toBe(0);
  });

  it("hidden-funds guard: many unseen ids count at 50 XLM each until they are read", async () => {
    const f = fakeChain();
    f.st.next = 1;
    const e = env();
    const { r } = make(f, e, { ttlMs: 60_000 });
    await r.read(REG, NOW_SEC);
    f.st.next = 41; // 40 unseen ids (a create_set flood)
    e.t.now += 61_000;
    expect(await r.read(REG, NOW_SEC)).toBe(XLM(50) * BigInt(40));
  });

  it("many new ids on a missing snapshot: bounded synchronous work, rest counted conservatively, then caught up in background", async () => {
    const f = fakeChain();
    for (let i = 1; i <= 40; i++) f.chests.set(i, f.open(1));
    f.st.next = 41;
    const e = env();
    const { r } = make(f, e, { maxNewPerRefresh: 10 });
    expect(await r.read(REG, NOW_SEC)).toBe(XLM(10) + XLM(50) * BigInt(30)); // 30 unseen > the inline limit
    expect(f.st.reads.length).toBe(10);
    await e.flush();
    expect(await r.read(REG, NOW_SEC)).toBe(XLM(40));
  });

  it("LAGGING RPC: an id that reads ChestNotFound is re-read for a while (not a set hole forever)", async () => {
    const f = fakeChain();
    f.chests.set(1, f.open(10));
    f.st.next = 3; // id 2 exists on chain but the node serving the read has not got it yet
    const e = env();
    const { r } = make(f, e, { ttlMs: 60_000, holeWindowMs: 600_000 });
    expect(await r.read(REG, NOW_SEC)).toBe(XLM(10));
    f.chests.set(2, f.open(7));
    e.t.now += 61_000;
    await r.read(REG, NOW_SEC);
    await e.flush();
    expect(await r.read(REG, NOW_SEC)).toBe(XLM(17));
  });

  it("a hole is only dropped after a re-read AFTER the window still says missing (a quiet period does not lose the chest)", async () => {
    const f = fakeChain();
    f.chests.set(1, f.open(10));
    f.st.next = 3; // id 2: lagging node
    const e = env();
    const { r } = make(f, e, { ttlMs: 60_000, holeWindowMs: 600_000 });
    expect(await r.read(REG, NOW_SEC)).toBe(XLM(10));
    f.chests.set(2, f.open(40));
    e.t.now += 20 * 60_000; // nobody used the relayer for 20 minutes
    await r.read(REG, NOW_SEC);
    await e.flush();
    expect(await r.read(REG, NOW_SEC)).toBe(XLM(50));
  });

  it("a real set hole stops being re-read once the window has passed", async () => {
    const f = fakeChain();
    f.st.next = 2; // id 1 is a set
    const e = env();
    const { r } = make(f, e, { ttlMs: 60_000, holeWindowMs: 120_000 });
    await r.read(REG, NOW_SEC);
    let reads = 0;
    for (let i = 0; i < 6; i++) {
      e.t.now += 61_000;
      f.st.reads.length = 0;
      await r.read(REG, NOW_SEC);
      await e.flush();
      reads += f.st.reads.filter((x) => x === 1).length;
    }
    expect(reads).toBeGreaterThanOrEqual(1);
    expect(reads).toBeLessThanOrEqual(3); // re-read inside the 2 minute window only
  });

  it("archived entries are not open and not holes; they do not fail the scan", async () => {
    const f = fakeChain();
    f.chests.set(1, "archived");
    f.chests.set(2, "archived");
    f.chests.set(3, f.open(4));
    f.st.next = 4;
    const { r, store } = make(f, env());
    expect(await r.read(REG, NOW_SEC)).toBe(XLM(4));
    expect(Object.keys((await store.load(REG))!.holes)).toEqual([]);
  });

  it("expired chests stop counting even from a stored snapshot", async () => {
    const f = fakeChain();
    f.chests.set(1, f.open(10, 1, 0, { deadline: NOW_SEC + 10 }));
    f.st.next = 2;
    const { r } = make(f, env());
    expect(await r.read(REG, NOW_SEC)).toBe(XLM(10));
    expect(await r.read(REG, NOW_SEC + 11)).toBe(BigInt(0));
  });

  it("a real read error propagates (fail closed) and the stored snapshot is untouched", async () => {
    const f = fakeChain();
    f.chests.set(1, f.open(10));
    f.chests.set(2, "error");
    f.st.next = 3;
    const e = env();
    const { r, store } = make(f, e);
    await expect(r.read(REG, NOW_SEC)).rejects.toThrow("rpc down");
    expect(await store.load(REG)).toBeNull();
    f.chests.set(2, f.open(5));
    expect(await r.read(REG, NOW_SEC)).toBe(XLM(15));
    f.st.failNext = true;
    await expect(r.read(REG, NOW_SEC)).rejects.toThrow("rpc down"); // NextId unreadable
  });

  it("the shared store failing is fail closed", async () => {
    const f = fakeChain();
    f.st.next = 1;
    const bad = { ...memoryExposureStore(), load: async () => Promise.reject(new Error("blob down")) };
    const r = createExposureReader(f.deps, bad, { now: env().now });
    await expect(r.read(REG, NOW_SEC)).rejects.toThrow("blob down");
  });

  it("re-reads of open chests are bounded per refresh (stale entries stay counted) and round robin", async () => {
    const f = fakeChain();
    for (let i = 1; i <= 6; i++) f.chests.set(i, f.open(1));
    f.st.next = 7;
    const e = env();
    const { r } = make(f, e, { ttlMs: 1000, maxRereadPerRefresh: 2 });
    await r.read(REG, NOW_SEC);
    e.t.now += 2000;
    f.st.reads.length = 0;
    await r.read(REG, NOW_SEC);
    await e.flush();
    expect(f.st.reads.length).toBe(2);
    const first = [...f.st.reads];
    e.t.now += 2000;
    f.st.reads.length = 0;
    await r.read(REG, NOW_SEC);
    await e.flush();
    expect(f.st.reads.some((i) => first.includes(i))).toBe(false);
    expect(await r.read(REG, NOW_SEC)).toBe(XLM(6));
  });

  it("holes are capped at a third of the re-read budget so open chests are still refreshed", async () => {
    const f = fakeChain();
    f.chests.set(21, f.open(1)); // ids 1..20 are missing (sets), chest 21 is open
    f.st.next = 22;
    const e = env();
    const { r } = make(f, e, { ttlMs: 1000, maxRereadPerRefresh: 9, maxNewPerRefresh: 500 });
    await r.read(REG, NOW_SEC);
    e.t.now += 2000;
    f.st.reads.length = 0;
    await r.read(REG, NOW_SEC);
    await e.flush();
    expect(f.st.reads.filter((i) => i <= 20).length).toBeLessThanOrEqual(3);
    expect(f.st.reads).toContain(21);
  });

  it("a failed background refresh backs off briefly (no retry on every request)", async () => {
    const f = fakeChain();
    f.chests.set(1, f.open(1));
    f.st.next = 2;
    const e = env();
    const { r } = make(f, e, { ttlMs: 1000, refreshGapMs: 10_000 });
    await r.read(REG, NOW_SEC);
    f.chests.set(1, "error"); // every refresh now fails while re-reading chest 1
    e.t.now += 2000;
    await r.read(REG, NOW_SEC);
    expect(e.jobs.length).toBe(1);
    await e.flush();
    e.t.now += 2000;
    await r.read(REG, NOW_SEC);
    expect(e.jobs.length).toBe(0); // inside the backoff
    e.t.now += 10_000;
    await r.read(REG, NOW_SEC);
    expect(e.jobs.length).toBe(1);
  });

  it("concurrent refreshes share one scan", async () => {
    const f = fakeChain();
    f.chests.set(1, f.open(10));
    f.st.next = 2;
    const { r } = make(f, env());
    const [a, b] = await Promise.all([r.read(REG, NOW_SEC), r.read(REG, NOW_SEC)]);
    expect(a).toBe(b);
    expect(f.st.reads).toEqual([1]);
  });
});

describe("pending creations (approved but not on the snapshot yet)", () => {
  it("count towards exposure at once, so later checks inside the TTL see them", async () => {
    const f = fakeChain();
    f.st.next = 1;
    const e = env();
    const { r } = make(f, e, { ttlMs: 60_000 });
    expect(await r.read(REG, NOW_SEC)).toBe(BigInt(0));
    await r.notePending(REG, XLM(300));
    await r.notePending(REG, XLM(200));
    expect(await r.read(REG, NOW_SEC)).toBe(XLM(500));
  });
  it("released when the relayed tx fails", async () => {
    const f = fakeChain();
    f.st.next = 1;
    const { r } = make(f, env());
    const p = await r.notePending(REG, XLM(300));
    await p.release();
    expect(await r.read(REG, NOW_SEC)).toBe(BigInt(0));
  });
  it("replaced by chain state once a refresh has run well after them, and capped in time", async () => {
    const f = fakeChain();
    f.st.next = 1;
    const e = env();
    const { r } = make(f, e, { ttlMs: 60_000 });
    await r.read(REG, NOW_SEC);
    await r.notePending(REG, XLM(300));
    // the chest lands on chain; a refresh runs 2 minutes later: pending no longer double counts
    f.chests.set(1, f.open(300));
    f.st.next = 2;
    e.t.now += 120_000;
    await r.read(REG, NOW_SEC);
    await e.flush();
    expect(await r.read(REG, NOW_SEC)).toBe(XLM(300));
  });
  const FP = "ab".repeat(32);
  it("an approved creation is not double counted once the chest shows up (matched by fingerprint)", async () => {
    const f = fakeChain();
    f.st.next = 1;
    const e = env();
    const { r } = make(f, e, { ttlMs: 60_000 });
    await r.read(REG, NOW_SEC);
    await r.notePending(REG, XLM(300), FP);
    f.chests.set(1, f.open(300, 1, 0, { fingerprintHex: FP }));
    f.st.next = 2;
    e.t.now += 1_000;
    expect(await r.read(REG, NOW_SEC)).toBe(XLM(300)); // inline read finds it and consumes the pending entry
    await e.flush();
    expect(await r.read(REG, NOW_SEC)).toBe(XLM(300));
  });
  it("a chest with the SAME funding but another fingerprint does not consume the pending entry", async () => {
    const f = fakeChain();
    f.st.next = 1;
    const { r } = make(f, env(), { ttlMs: 60_000 });
    await r.read(REG, NOW_SEC);
    await r.notePending(REG, XLM(300), FP);
    f.chests.set(1, f.open(300, 1, 0, { fingerprintHex: "cd".repeat(32) })); // someone else's chest
    f.st.next = 2;
    expect(await r.read(REG, NOW_SEC)).toBe(XLM(600));
  });
  it("without a fingerprint the pending entry is kept (conservative)", async () => {
    const f = fakeChain();
    f.st.next = 1;
    const { r } = make(f, env(), { ttlMs: 60_000 });
    await r.read(REG, NOW_SEC);
    await r.notePending(REG, XLM(300));
    f.chests.set(1, f.open(300));
    f.st.next = 2;
    expect(await r.read(REG, NOW_SEC)).toBe(XLM(600));
  });
  it("pending file names round-trip (the amount lives in the name, so listing needs no reads)", () => {
    const p = pendingPath(REG, 1_700_000_000_000, XLM(300), "ab".repeat(32), "abc");
    expect(parsePendingPath(p)).toEqual({ at: 1_700_000_000_000, funding: XLM(300), fingerprintHex: "ab".repeat(32), key: "abc" });
    const noFp = pendingPath(REG, 1_700_000_000_000, XLM(300), undefined, "abc");
    expect(parsePendingPath(noFp)).toEqual({ at: 1_700_000_000_000, funding: XLM(300), fingerprintHex: undefined, key: "abc" });
    expect(parsePendingPath("relay/exposure/CREG/pending/garbage.json")).toBeNull();
  });
});
