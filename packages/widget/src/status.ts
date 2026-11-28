export type ChestStatus = "open" | "claimed-out" | "expired" | "closed";

export interface StatusInput {
  closed?: boolean;
  claims?: number;
  maxClaims?: number;
  /** Unix seconds; absent or 0 means no deadline. */
  deadline?: number;
}

export function deriveStatus(c: StatusInput, nowSec: number): ChestStatus {
  if (c.closed) return "closed";
  if (typeof c.claims === "number" && typeof c.maxClaims === "number" && c.maxClaims > 0 && c.claims >= c.maxClaims)
    return "claimed-out";
  if (c.deadline && c.deadline <= nowSec) return "expired";
  return "open";
}

export function deadlineLabel(deadline: number | undefined, nowSec: number): string {
  if (!deadline) return "No deadline";
  const s = deadline - nowSec;
  if (s <= 0) return "Ended";
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `Ends in ${d ? `${d}d ` : ""}${d || h ? `${h}h` : `${m}m`}`.trim();
}
