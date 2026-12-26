/**
 * Event-mode caps and amount parsing (testnet only). Pure and free of server imports, so the organizer form in the
 * browser, the CSV import and the server routes all share them. The stateful limits live in lib/event-limits.ts.
 * All amounts are integer stroops (1 XLM = 10^7) so the 200 / 200.0000001 XLM boundary is exact.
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
