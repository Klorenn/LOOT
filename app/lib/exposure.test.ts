import { describe, expect, it } from "vitest";
import { createExposureReader, type ChestLite } from "./exposure";

const XLM = (n: number) => BigInt(Math.round(n * 1e7));
const NOW_SEC = 1_800_000_000;
const REG = "CREG";

/** Fake chain: `chests` by local id (undefined = set id / missing), `next` = registry NextId. */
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
      if (c === undefined) throw new Error("HostError: Error(Contract, #1)"); // ChestNotFound (set ids are holes)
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

const clock = () => {
  const t = { now: 1_000_000 };
  return { t, now: () => t.now };
};

describe("exposure snapshot reader", () => {
  it("first read scans every id; sets (missing) are skipped; sums open prize x remaining", async () => {
    const f = fakeChain();
    f.chests.set(1, f.open(10, 5, 2)); // 30
    f.chests.set(3, f.open(1, 2)); // 2
    f.st.next = 4; // id 2 is a set
    const { now } = clock();
    const read = createExposureReader(f.deps, { now });
    expect(await read(REG, NOW_SEC)).toBe(XLM(32));
    expect(f.st.reads.sort()).toEqual([1, 2, 3]);
  });

  it("within the TTL nothing is read again", async () => {
    const f = fakeChain();
    f.chests.set(1, f.open(10));
    f.st.next = 2;
    const { now } = clock();
    const read = createExposureReader(f.deps, { now, ttlMs: 60_000 });
    await read(REG, NOW_SEC);
    f.st.reads.length = 0;
    f.st.nextReads = 0;
    expect(await read(REG, NOW_SEC)).toBe(XLM(10));
    expect(f.st.reads).toEqual([]);
    expect(f.st.nextReads).toBe(0);
  });

  it("after the TTL it is incremental: re-reads only still-open chests plus the new ids", async () => {
    const f = fakeChain();
    f.chests.set(1, f.open(10)); // will be exhausted
    f.chests.set(2, f.open(5, 2)); // stays open
    f.chests.set(3, f.open(1, 1, 0, { closed: true })); // never open
    f.st.next = 4;
    const c = clock();
    const read = createExposureReader(f.deps, { now: c.now, ttlMs: 60_000 });
    expect(await read(REG, NOW_SEC)).toBe(XLM(20));
    // chest 1 got claimed, chest 4 is new
    f.chests.set(1, f.open(10, 1, 1));
    f.chests.set(4, f.open(7));
    f.st.next = 5;
    f.st.reads.length = 0;
    c.t.now += 61_000;
    expect(await read(REG, NOW_SEC)).toBe(XLM(10) + XLM(7));
    // 3 was closed and is never re-read; 1 and 2 were open; 4 is new
    expect(f.st.reads.sort()).toEqual([1, 2, 4]);
    // 1 left the open set: the next refresh does not re-read it
    f.st.reads.length = 0;
    c.t.now += 61_000;
    await read(REG, NOW_SEC);
    expect(f.st.reads.sort()).toEqual([2, 4]);
  });

  it("archived entries (simulation without result) are not open; they do not fail the scan", async () => {
    const f = fakeChain();
    f.chests.set(1, "archived");
    f.chests.set(2, "archived");
    f.chests.set(3, f.open(4));
    f.st.next = 4;
    const read = createExposureReader(f.deps, { now: clock().now });
    expect(await read(REG, NOW_SEC)).toBe(XLM(4));
  });

  it("expired chests stop counting even from a cached snapshot", async () => {
    const f = fakeChain();
    f.chests.set(1, f.open(10, 1, 0, { deadline: NOW_SEC + 10 }));
    f.st.next = 2;
    const read = createExposureReader(f.deps, { now: clock().now });
    expect(await read(REG, NOW_SEC)).toBe(XLM(10));
    expect(await read(REG, NOW_SEC + 11)).toBe(BigInt(0));
  });

  it("a real read error propagates (fail closed) and the snapshot is kept for the retry", async () => {
    const f = fakeChain();
    f.chests.set(1, f.open(10));
    f.chests.set(2, "error");
    f.st.next = 3;
    const c = clock();
    const read = createExposureReader(f.deps, { now: c.now });
    await expect(read(REG, NOW_SEC)).rejects.toThrow("rpc down");
    f.chests.set(2, f.open(5));
    expect(await read(REG, NOW_SEC)).toBe(XLM(15)); // retried at once: a failed refresh does not start the TTL
    f.st.failNext = true;
    c.t.now += 61_000;
    await expect(read(REG, NOW_SEC)).rejects.toThrow("rpc down");
  });

  it("many new ids are bounded per refresh: it fails closed until it has caught up, then answers", async () => {
    const f = fakeChain();
    for (let i = 1; i <= 25; i++) f.chests.set(i, f.open(1));
    f.st.next = 26;
    const read = createExposureReader(f.deps, { now: clock().now, maxNewPerRefresh: 10 });
    await expect(read(REG, NOW_SEC)).rejects.toThrow(/catching up/);
    expect(f.st.reads.length).toBe(10);
    await expect(read(REG, NOW_SEC)).rejects.toThrow(/catching up/);
    expect(await read(REG, NOW_SEC)).toBe(XLM(25));
  });

  it("re-reads of open chests are bounded per refresh (stale entries stay counted, never dropped)", async () => {
    const f = fakeChain();
    for (let i = 1; i <= 6; i++) f.chests.set(i, f.open(1));
    f.st.next = 7;
    const c = clock();
    const read = createExposureReader(f.deps, { now: c.now, ttlMs: 1000, maxRereadPerRefresh: 2 });
    await read(REG, NOW_SEC);
    f.st.reads.length = 0;
    c.t.now += 2000;
    expect(await read(REG, NOW_SEC)).toBe(XLM(6));
    expect(f.st.reads.length).toBe(2);
    // round robin: the next refresh reads different ids
    const first = [...f.st.reads];
    f.st.reads.length = 0;
    c.t.now += 2000;
    await read(REG, NOW_SEC);
    expect(f.st.reads.some((i) => first.includes(i))).toBe(false);
  });

  it("concurrent callers share one refresh", async () => {
    const f = fakeChain();
    f.chests.set(1, f.open(10));
    f.st.next = 2;
    const read = createExposureReader(f.deps, { now: clock().now });
    const [a, b] = await Promise.all([read(REG, NOW_SEC), read(REG, NOW_SEC)]);
    expect(a).toBe(b);
    expect(f.st.reads).toEqual([1]);
  });
});
