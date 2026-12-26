import { describe, expect, it } from "vitest";
import { memoryKv } from "./event-kv";
import { EVENT_CODE, eventStore, kvLimitStore, newEventCode, type EventRecord } from "./event-store";
import { EVENT_LIMITS, reservePoolOutflow } from "./event-limits";

const XLM = BigInt(10_000_000);
const rec = (code: string): EventRecord => ({
  v: 1, code, title: "T", organizer: "CORG", account: "GACC", sealed: "x", deadline: 1, totalStroops: "1", fundedStroops: "2", createdAt: "now", chests: [],
});

describe("event codes", () => {
  it("are 10 unambiguous characters and unique enough", () => {
    const codes = new Set(Array.from({ length: 200 }, newEventCode));
    expect(codes.size).toBe(200);
    for (const c of codes) expect(c).toMatch(EVENT_CODE);
  });
  it("getEvent refuses anything that is not a code (no path tricks)", async () => {
    const s = eventStore(memoryKv());
    expect(await s.getEvent("../../x")).toBeNull();
    expect(await s.getEvent("")).toBeNull();
  });
});

describe("eventStore", () => {
  it("the event record and each chest result are write-once", async () => {
    const s = eventStore(memoryKv());
    const code = newEventCode();
    expect(await s.saveEvent(rec(code))).toBe(true);
    expect(await s.saveEvent({ ...rec(code), title: "other" })).toBe(false);
    expect((await s.getEvent(code))?.title).toBe("T");
    expect(await s.saveChest(code, 0, { ref: 7, txHash: "a" })).toBe(true);
    expect(await s.saveChest(code, 0, { ref: 8, txHash: "b" })).toBe(false);
    expect(await s.getChests(code, 2)).toEqual([{ ref: 7, txHash: "a" }, null]);
  });
  it("a passkey holds at most 2 open events; closing one frees a slot; other passkeys are independent", async () => {
    const s = eventStore(memoryKv());
    expect(await s.openSlot("C1", "aaaaaaaaaa")).toBe(true);
    expect(await s.openSlot("C1", "bbbbbbbbbb")).toBe(true);
    expect(await s.openSlot("C1", "cccccccccc")).toBe(false);
    expect(await s.openCodes("C1")).toEqual(["aaaaaaaaaa", "bbbbbbbbbb"]);
    expect(await s.openSlot("C2", "cccccccccc")).toBe(true);
    await s.closeSlot("C1", "aaaaaaaaaa");
    expect(await s.openSlot("C1", "cccccccccc")).toBe(true);
  });
});

describe("kvLimitStore", () => {
  it("pool outflow: 1,000 XLM per UTC day, exact at the boundary, refunds free budget", async () => {
    const store = kvLimitStore(memoryKv());
    const now = Date.UTC(2026, 11, 22, 12);
    expect((await reservePoolOutflow({ store, stroops: BigInt(600) * XLM, now })).ok).toBe(true);
    const id = store.lastId();
    expect((await reservePoolOutflow({ store, stroops: BigInt(400) * XLM, now })).ok).toBe(true);
    expect(await reservePoolOutflow({ store, stroops: BigInt(1), now })).toEqual({ ok: false, code: "pool_daily_cap" });
    expect(await store.outflowOn("2026-12-22")).toBe(EVENT_LIMITS.poolOutflowPerDayStroops);
    await store.refund("2026-12-22", BigInt(600) * XLM, id);
    expect((await reservePoolOutflow({ store, stroops: BigInt(600) * XLM, now })).ok).toBe(true);
    // next day starts from zero
    expect((await reservePoolOutflow({ store, stroops: BigInt(1000) * XLM, now: now + 86_400_000 })).ok).toBe(true);
  });
  it("concurrent reservations never exceed the cap", async () => {
    const store = kvLimitStore(memoryKv());
    const now = Date.UTC(2026, 11, 22);
    const r = await Promise.all(Array.from({ length: 12 }, () => reservePoolOutflow({ store, stroops: BigInt(200) * XLM, now })));
    expect(r.filter((x) => x.ok).length).toBeLessThanOrEqual(5);
    expect(await store.outflowOn("2026-12-22")).toBeLessThanOrEqual(EVENT_LIMITS.poolOutflowPerDayStroops);
  });
});
