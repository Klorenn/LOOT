/**
 * Mainnet: the relayer only sponsors claims on registry v2 chests that pay at least MIN_SPONSORED_PRIZE_XLM_MAINNET
 * (default 0.1 XLM) per claim. Anyone can create a v2 chest directly on the contract (prize 1 stroop x a huge
 * max_claims) and then ask for sponsored claims; without a floor the relayer would pay the fee of each of them.
 * The prize is always read from the chain (get_chest), never from the request.
 */
export const DEFAULT_MIN_SPONSORED_PRIZE_XLM = 0.1;

export function minSponsoredPrizeStroops(): bigint {
  const n = Number((process.env.MIN_SPONSORED_PRIZE_XLM_MAINNET ?? "").trim());
  const xlm = Number.isFinite(n) && n > 0 ? n : DEFAULT_MIN_SPONSORED_PRIZE_XLM;
  return BigInt(Math.round(xlm * 1e7));
}

/** null = sponsorable; otherwise the 403 body. */
export function sponsorPrizeError(prizeStroops: bigint): { error: string; code: "prize_too_small" } | null {
  const min = minSponsoredPrizeStroops();
  return prizeStroops >= min
    ? null
    : { error: "This chest pays too little per claim for LOOT to sponsor the network fee. Claim it with a Stellar wallet that pays its own fee.", code: "prize_too_small" };
}
