import { describe, expect, it } from "vitest";
import type { MarkerStore } from "./persistent-limit";
import {
  EVENT_LIMITS,
  checkCreateEvent,
  eventNewIpGate,
  isEventOwner,
  memoryLimitStore,
  reservePoolOutflow,
  utcDay,
  validateEventPlan,
  xlmToStroops,
} from "./event-limits";

const ORG_A = "CA" + "A".repeat(54) + "B";
const ORG_B = "CA" + "A".repeat(54) + "C";
const T0 = Date.UTC(2026, 11, 6, 12, 0, 0);

function memMarkers(): MarkerStore & { fail?: boolean } {
  const m = new Set<string>();
  const s: MarkerStore & { fail?: boolean } = {
    async add(k) {
      if (s.fail) throw new Error("down");
      m.add(k);
      return k;
    },
    async count(prefix, upTo) {
      return Math.min([...m].filter((k) => k.startsWith(prefix)).length, upTo);
    },
    async remove(h) {
      m.delete(h);
    },
  };
  return s;
}

describe("xlmToStroops", () => {
  it("parses up to 7 decimals exactly", () => {
    expect(xlmToStroops("200")).toBe(BigInt(2_000_000_000));
    expect(xlmToStroops("200.0000001")).toBe(BigInt(2_000_000_001));
    expect(xlmToStroops(0.5)).toBe(BigInt(5_000_000));
  });
  it("rejects bad or over-precise amounts", () => {
    for (const bad of ["", "abc", "-1", "1.00000001", "1e3", Number.NaN, Infinity, "0x10"]) {
      expect(xlmToStroops(bad as never)).toBeNull();
    }
  });
});

describe("validateEventPlan (per event: 20 chests, 200 XLM)", () => {
  it("chests: 20 ok, 21 rejected", () => {
    expect(validateEventPlan({ chests: 20, totalXlm: "10" }).ok).toBe(true);
    expect(validateEventPlan({ chests: 21, totalXlm: "10" })).toEqual({ ok: false, code: "too_many_chests" });
  });
  it("chests must be a positive integer", () => {
    for (const c of [0, -1, 1.5, Number.NaN]) {
      expect(validateEventPlan({ chests: c, totalXlm: "1" })).toEqual({ ok: false, code: "invalid_plan" });
    }
  });
  it("XLM: 200 ok, 200.0000001 rejected", () => {
    expect(validateEventPlan({ chests: 20, totalXlm: "200" }).ok).toBe(true);
    expect(validateEventPlan({ chests: 20, totalXlm: "200.0000001" })).toEqual({ ok: false, code: "over_total_xlm" });
  });
  it("zero or malformed total is invalid", () => {
    expect(validateEventPlan({ chests: 1, totalXlm: "0" })).toEqual({ ok: false, code: "invalid_plan" });
    expect(validateEventPlan({ chests: 1, totalXlm: "x" })).toEqual({ ok: false, code: "invalid_plan" });
  });
});

describe("open events per passkey (max 2)", () => {
  it("2nd allowed, 3rd rejected, closing frees a slot", async () => {
    const store = memoryLimitStore();
    const plan = { chests: 5, totalXlm: "10" };
    expect((await checkCreateEvent({ store, organizer: ORG_A, plan, now: T0 })).ok).toBe(true);
    store.openEvent(ORG_A, "e1");
    expect((await checkCreateEvent({ store, organizer: ORG_A, plan, now: T0 })).ok).toBe(true);
    store.openEvent(ORG_A, "e2");
    expect(await checkCreateEvent({ store, organizer: ORG_A, plan, now: T0 })).toEqual({ ok: false, code: "too_many_open_events" });
    // a different passkey is independent
    expect((await checkCreateEvent({ store, organizer: ORG_B, plan, now: T0 })).ok).toBe(true);
    store.closeEvent(ORG_A, "e1");
    expect((await checkCreateEvent({ store, organizer: ORG_A, plan, now: T0 })).ok).toBe(true);
  });
  it("checkCreateEvent also enforces the plan limits", async () => {
    const store = memoryLimitStore();
    expect(await checkCreateEvent({ store, organizer: ORG_A, plan: { chests: 21, totalXlm: "1" }, now: T0 })).toEqual({
      ok: false,
      code: "too_many_chests",
    });
  });
});

describe("pool outflow (1,000 XLM per UTC day)", () => {
  it("allows up to exactly the cap and rejects 1 stroop more", async () => {
    const store = memoryLimitStore();
    expect(await reservePoolOutflow({ store, stroops: xlmToStroops("1000")!, now: T0 })).toEqual({ ok: true });
    expect(await reservePoolOutflow({ store, stroops: BigInt(1), now: T0 })).toEqual({ ok: false, code: "pool_daily_cap" });
  });
  it("a rejected reservation does not consume budget", async () => {
    const store = memoryLimitStore();
    expect((await reservePoolOutflow({ store, stroops: xlmToStroops("999")!, now: T0 })).ok).toBe(true);
    expect((await reservePoolOutflow({ store, stroops: xlmToStroops("2")!, now: T0 })).ok).toBe(false);
    expect((await reservePoolOutflow({ store, stroops: xlmToStroops("1")!, now: T0 })).ok).toBe(true);
  });
  it("rolls over at UTC midnight", async () => {
    const store = memoryLimitStore();
    const late = Date.UTC(2026, 11, 6, 23, 59, 59);
    const next = Date.UTC(2026, 11, 7, 0, 0, 0);
    expect(utcDay(late)).toBe("2026-12-06");
    expect(utcDay(next)).toBe("2026-12-07");
    expect((await reservePoolOutflow({ store, stroops: EVENT_LIMITS.poolOutflowPerDayStroops, now: late })).ok).toBe(true);
    expect((await reservePoolOutflow({ store, stroops: BigInt(1), now: late })).ok).toBe(false);
    expect((await reservePoolOutflow({ store, stroops: EVENT_LIMITS.poolOutflowPerDayStroops, now: next })).ok).toBe(true);
  });
  it("checkCreateEvent refuses an event that would exceed today's pool budget", async () => {
    const store = memoryLimitStore();
    await reservePoolOutflow({ store, stroops: xlmToStroops("900")!, now: T0 });
    const r = await checkCreateEvent({ store, organizer: ORG_A, plan: { chests: 10, totalXlm: "101" }, now: T0 });
    expect(r).toEqual({ ok: false, code: "pool_daily_cap" });
    expect((await checkCreateEvent({ store, organizer: ORG_A, plan: { chests: 10, totalXlm: "100" }, now: T0 })).ok).toBe(true);
  });
  it("rejects non-positive reservations", async () => {
    const store = memoryLimitStore();
    expect((await reservePoolOutflow({ store, stroops: BigInt(0), now: T0 })).ok).toBe(false);
    expect((await reservePoolOutflow({ store, stroops: -BigInt(5), now: T0 })).ok).toBe(false);
  });
});

describe("per-IP rate limit for /event/new", () => {
  it("allows the budget, then denies; other IPs and later minutes are fresh", async () => {
    const store = memMarkers();
    for (let n = 0; n < EVENT_LIMITS.newPerIpPerMin; n++) {
      expect((await eventNewIpGate({ store, ip: "1.2.3.4", now: T0 })).ok).toBe(true);
    }
    expect(await eventNewIpGate({ store, ip: "1.2.3.4", now: T0 })).toEqual({ ok: false, reason: "rate_limited" });
    expect((await eventNewIpGate({ store, ip: "5.6.7.8", now: T0 })).ok).toBe(true);
    expect((await eventNewIpGate({ store, ip: "1.2.3.4", now: T0 + 60_000 })).ok).toBe(true);
  });
  it("fails closed when the store is down", async () => {
    const store = memMarkers();
    store.fail = true;
    expect(await eventNewIpGate({ store, ip: "1.2.3.4", now: T0 })).toEqual({ ok: false, reason: "unavailable" });
  });
});

describe("ownership (only the creating passkey exports/closes)", () => {
  it("accepts the creator only", () => {
    expect(isEventOwner({ organizer: ORG_A }, ORG_A)).toBe(true);
    expect(isEventOwner({ organizer: ORG_A }, ORG_B)).toBe(false);
  });
  it("denies a missing or empty organizer, even against an empty owner", () => {
    expect(isEventOwner({ organizer: ORG_A }, null)).toBe(false);
    expect(isEventOwner({ organizer: ORG_A }, "")).toBe(false);
    expect(isEventOwner({ organizer: "" }, "")).toBe(false);
  });
});
