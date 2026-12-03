/** Pure status/escrow derivation shared by /explore, /dashboard and the set API. Same shape for registry v1 and v2 (lib/chain.ts). */

export type ChestStatus = "open" | "claimed" | "expired" | "closed";

export type StatusInput = {
  closed: boolean;
  claims: number;
  maxClaims: number;
  /** unix seconds; 0 = no deadline */
  deadline: number;
  /** stroops per place */
  prize: bigint;
};

/** closed wins (funds already refunded); then sold out; then past deadline (unclaimed prize still held until close_chest). */
export function statusOf(c: Omit<StatusInput, "prize">, nowSec = Math.floor(Date.now() / 1000)): ChestStatus {
  if (c.closed) return "closed";
  if (c.claims >= c.maxClaims) return "claimed";
  if (c.deadline && c.deadline < nowSec) return "expired";
  return "open";
}

/** Stroops still held by the contract: prize x unclaimed places, until the chest is closed. */
export function escrowOf(c: StatusInput): bigint {
  if (c.closed) return BigInt(0);
  return c.prize * BigInt(Math.max(0, c.maxClaims - c.claims));
}

/** Chest page: status from the API meta (deadline in unix seconds, counters may be absent). */
export function metaStatus(
  m: { closed?: boolean; claims?: number; maxClaims?: number; deadline?: number },
  nowSec = Math.floor(Date.now() / 1000),
): ChestStatus {
  return statusOf(
    {
      closed: m.closed === true,
      claims: m.claims ?? 0,
      // no known max: never "sold out"
      maxClaims: m.maxClaims ? m.maxClaims : Number.POSITIVE_INFINITY,
      deadline: m.deadline ?? 0,
    },
    nowSec,
  );
}
