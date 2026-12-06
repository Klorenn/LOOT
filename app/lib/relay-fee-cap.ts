import type { NetConfig } from "./network";

export type RelayFeeKind = "create_chest" | "claim" | "claim_v2" | "close_chest" | "transfer" | "wallet_deploy";

const envNum = (v: string | undefined) => (Number(v) > 0 ? Number(v) : 0);

/**
 * Cap on the FINAL tx fee the relayer pays (stroops), per request kind, on BOTH networks.
 *  - mainnet: 0.3 XLM (RELAY_MAX_FEE_STROOPS_MAINNET); wallet deploy 1 XLM (RELAY_MAX_DEPLOY_FEE_STROOPS_MAINNET).
 *    Mainnet never reads the testnet variables.
 *  - testnet: 10 XLM for ordinary txs (RELAY_MAX_FEE_STROOPS; real ones cost well under 1 XLM) and 3 XLM for the
 *    wallet deploy (RELAY_MAX_DEPLOY_FEE_STROOPS; raised from 1 XLM on 2026-12-06, see below). Measured with scripts/measure-wallet-deploy.mjs (simulation of
 *    the real shared-deployer deploy with a Genesis proof, 2026-10-28): resource fee 3,434,759 stroops (0.343 XLM).
 *    The old 1 XLM cap was that plus ~2.9x margin; prices drifted past it (see the wallet_deploy branch). If the wallet wasm ever needs a restore
 *    (the old 4.29e9-stroop observation), deploys are refused with fee_cap instead of draining the relayer:
 *    extend the wasm TTL, or raise the env cap on purpose.
 *    Testnet XLM is free but a faucet-funded relayer is still a shared resource: no request gets a blank check.
 */
export function relayMaxFee(c: Pick<NetConfig, "IS_MAINNET">, kind?: RelayFeeKind): bigint {
  if (c.IS_MAINNET) {
    if (kind === "wallet_deploy") return BigInt(envNum(process.env.RELAY_MAX_DEPLOY_FEE_STROOPS_MAINNET) || 10_000_000);
    return BigInt(envNum(process.env.RELAY_MAX_FEE_STROOPS_MAINNET) || 3_000_000);
  }
  // Testnet wallet deploy: resource fee measured 3,434,759 (2026-10-28) and 8,188,919 (2026-12-06, CI passkey
  // signup, passkey/send log). 30,000,000 (3 XLM) = ~3.7x the latest value, for further price drift.
  if (kind === "wallet_deploy") return BigInt(envNum(process.env.RELAY_MAX_DEPLOY_FEE_STROOPS) || 30_000_000);
  // Registry v2 claim (player-signed, recipient.require_auth). Measurements on testnet, resource fee incl. the 1e8
  // instruction leeway (the fee is the simulated minResourceFee, the route adds no multiplier on top):
  //  - 2026-10-28, G recipient (app/scripts/e2e-claim-auth.mjs): 895,284 stroops.
  //  - 2026-12-06, passkey (C) recipient, from the failing CI e2e: 26,425,250 stroops (2.64 XLM). A passkey claim runs
  //    the wallet's __check_auth (secp256r1) next to the BN254 proof check, and testnet resource prices rose.
  // Cap 5 XLM = ~1.9x the passkey measurement for further drift; still half the 10 XLM generic cap. Sponsored
  // recipients are only G accounts or the canonical wallet wasm (lib/claim-recipient.ts), so a hostile contract
  // cannot inflate this. Mainnet does not use this branch (it returns above).
  if (kind === "claim_v2") return BigInt(envNum(process.env.RELAY_MAX_CLAIM_V2_FEE_STROOPS) || 50_000_000);
  return BigInt(envNum(process.env.RELAY_MAX_FEE_STROOPS) || 100_000_000);
}
