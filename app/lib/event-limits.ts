import { ipKey, recordHit, type MarkerStore } from "./persistent-limit";

/**
 * Event-mode limits (testnet only). Pure and injectable: no env, no clock, no network. Callers pass `now`
 * and a store; the event-creation route (next sprint) wires a Blob-backed store. New passkeys are free, so the
 * binding limits are on money and rate, not on identities. All amounts are integer stroops (1 XLM = 10^7)
 * so the 200 / 200.0000001 XLM boundary is exact.
 */
const STROOPS = BigInt(10_000_000);

export const EVENT_LIMITS = {
  maxChestsPerEvent: 20,
  maxTotalStroopsPerEvent: BigInt(200) * STROOPS,
  maxOpenEventsPerPasskey: 2,
  poolOutflowPerDayStroops: BigInt(1_000) * STROOPS,
  /** Organizer sign-in and event-creation entry points, per client IP. */
  newPerIpPerMin: 20,
} as const;

/** "200.5" | 200.5 -> stroops; null for anything that is not a plain non-negative decimal with <= 7 decimals. */
export function xlmToStroops(v: string | number): bigint | null {
  const s = typeof v === "number" ? (Number.isFinite(v) ? String(v) : "") : String(v ?? "");
  const m = /^(\d{1,12})(?:\.(\d{1,7}))?$/.exec(s.trim());
  if (!m) return null;
  return BigInt(m[1]) * STROOPS + BigInt((m[2] ?? "").padEnd(7, "0") || "0");
}

export type LimitCode = "invalid_plan" | "too_many_chests" | "over_total_xlm" | "too_many_open_events" | "pool_daily_cap";
export type LimitFail = { ok: false; code: LimitCode };

export type EventPlan = { chests: number; totalXlm: string | number };

/** Per-event caps: <= 20 chests and <= 200 XLM in total. */
export function validateEventPlan(plan: EventPlan): { ok: true; totalStroops: bigint } | LimitFail {
  const stroops = xlmToStroops(plan?.totalXlm as string | number);
  if (!Number.isInteger(plan?.chests) || plan.chests < 1 || stroops === null || stroops <= BigInt(0)) return { ok: false, code: "invalid_plan" };
  if (plan.chests > EVENT_LIMITS.maxChestsPerEvent) return { ok: false, code: "too_many_chests" };
  if (stroops > EVENT_LIMITS.maxTotalStroopsPerEvent) return { ok: false, code: "over_total_xlm" };
  return { ok: true, totalStroops: stroops };
}

/**
 * Persistence the limits need. `tryAddOutflow` must be atomic in a real store (add only if the day's total
 * stays <= cap); the in-memory one below is trivially atomic.
 */
export interface LimitStore {
  countOpenEvents(organizer: string): Promise<number>;
  outflowOn(day: string): Promise<bigint>;
  tryAddOutflow(day: string, stroops: bigint, cap: bigint): Promise<boolean>;
}

export function memoryLimitStore(): LimitStore & {
  openEvent(organizer: string, eventId: string): void;
  closeEvent(organizer: string, eventId: string): void;
} {
  const open = new Map<string, Set<string>>();
  const out = new Map<string, bigint>();
  return {
    async countOpenEvents(o) {
      return open.get(o)?.size ?? 0;
    },
    async outflowOn(d) {
      return out.get(d) ?? BigInt(0);
    },
    async tryAddOutflow(d, s, cap) {
      const next = (out.get(d) ?? BigInt(0)) + s;
      if (next > cap) return false;
      out.set(d, next);
      return true;
    },
    openEvent(o, id) {
      open.set(o, (open.get(o) ?? new Set()).add(id));
    },
    closeEvent(o, id) {
      open.get(o)?.delete(id);
    },
  };
}

/** UTC calendar day, the pool-outflow bucket. */
export const utcDay = (now: number): string => new Date(now).toISOString().slice(0, 10);

/**
 * Read-only pre-check for creating an event: plan caps, open events for this passkey, and today's pool
 * budget. It does not spend anything; the creation route then calls `reservePoolOutflow`.
 */
export async function checkCreateEvent(i: {
  store: LimitStore;
  organizer: string;
  plan: EventPlan;
  now: number;
}): Promise<{ ok: true; totalStroops: bigint } | LimitFail> {
  const plan = validateEventPlan(i.plan);
  if (!plan.ok) return plan;
  if ((await i.store.countOpenEvents(i.organizer)) >= EVENT_LIMITS.maxOpenEventsPerPasskey) return { ok: false, code: "too_many_open_events" };
  const spent = await i.store.outflowOn(utcDay(i.now));
  if (spent + plan.totalStroops > EVENT_LIMITS.poolOutflowPerDayStroops) return { ok: false, code: "pool_daily_cap" };
  return { ok: true, totalStroops: plan.totalStroops };
}

/** Spend `stroops` of today's pool budget (<= 1,000 XLM per UTC day), or refuse without spending. */
export async function reservePoolOutflow(i: { store: LimitStore; stroops: bigint; now: number }): Promise<{ ok: true } | LimitFail> {
  if (i.stroops <= BigInt(0)) return { ok: false, code: "invalid_plan" };
  const ok = await i.store.tryAddOutflow(utcDay(i.now), i.stroops, EVENT_LIMITS.poolOutflowPerDayStroops);
  return ok ? { ok: true } : { ok: false, code: "pool_daily_cap" };
}

/**
 * Per-IP budget for the organizer entry points behind `/event/new`. Reuses the persistent Blob marker limiter
 * (shared across serverless instances); a store error DENIES, like the relayer gates.
 */
export async function eventNewIpGate(i: {
  store: MarkerStore;
  ip: string;
  now?: number;
}): Promise<{ ok: true } | { ok: false; reason: "rate_limited" | "unavailable" }> {
  const minute = Math.floor((i.now ?? Date.now()) / 60_000);
  try {
    const r = await recordHit(i.store, `event/testnet/rl/new/${ipKey(i.ip)}/${minute}/`, EVENT_LIMITS.newPerIpPerMin);
    return r.ok ? { ok: true } : { ok: false, reason: "rate_limited" };
  } catch (e) {
    console.error("event rate-limit store error", (e as Error)?.name);
    return { ok: false, reason: "unavailable" };
  }
}

/** Only the creating organizer (passkey identity) may export or close an event. */
export function isEventOwner(event: { organizer: string }, organizer: string | null | undefined): boolean {
  return !!organizer && !!event.organizer && organizer === event.organizer;
}
