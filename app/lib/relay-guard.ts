import { WALLET_WASM_HASH, type NetConfig } from "./network";
import { checkExposure, checkRelayable, type RelayVerdict } from "./relay-policy";
import { openV2 } from "./testnet-features";
import { readChest } from "./chain";
import { relayMaxFee } from "./relay-fee-cap";
import { exposureLimitStroops, v2Exposure } from "./exposure";

// Per-kind fee caps live in ./relay-fee-cap (both networks); re-exported for the routes.
export { relayMaxFee };

const limitsFrom = (caps: { maxPrizePerPlaceXlm: number; maxTotalPrizeXlm: number }) => ({
  // Infinity (v2 has no per-claim cap) falls back to the total cap
  maxPrizeStroops: BigInt(Math.round(Math.min(caps.maxPrizePerPlaceXlm, caps.maxTotalPrizeXlm) * 1e7)),
  maxTotalStroops: BigInt(Math.round(caps.maxTotalPrizeXlm * 1e7)),
  maxDeadlineSecs: 30 * 86400,
  nowSec: Math.floor(Date.now() / 1000),
});

/**
 * Soft stop on open funds for a vetted creation. Called by the route AFTER the persistent gate and the relayer balance
 * check (it reads the chain). Only relayed registry v2 creations on mainnet carry `fundingStroops`.
 */
export async function checkCreationExposure(
  c: NetConfig,
  v: RelayVerdict,
): Promise<{ ok: true; release: () => Promise<void> } | { ok: false; reason: string; code: "exposure_limit" | "exposure_unavailable" }> {
  const none = { ok: true as const, release: async () => undefined };
  if (!openV2(c) || !v.ok || v.fundingStroops === undefined) return none;
  const reg = c.REGISTRY_V2.chest;
  const r = await checkExposure(v.fundingStroops, { limitStroops: exposureLimitStroops(), read: () => v2Exposure.read(reg) });
  if (!r.ok) return r;
  // record the approval so checks inside the snapshot TTL see it (reconciled by the next refresh); released if the relayed tx fails
  try {
    return { ok: true, release: (await v2Exposure.notePending(reg, v.fundingStroops, v.fingerprintHex)).release };
  } catch {
    return { ok: false, reason: "open exposure cannot be recorded right now, try again later", code: "exposure_unavailable" };
  }
}

/** Valida la tx contra la política de la red (contratos, argumentos, cofres) y el tope de fee declarada. */
export async function vetRelayTx(xdrB64: string, c: NetConfig, relayerPublicKey?: string): Promise<RelayVerdict> {
  const v = await checkRelayable(xdrB64, c.NETWORK.passphrase, {
    registry: c.CONTRACTS.chest,
    registryV2: c.REGISTRY_V2.chest || undefined,
    xlmSac: c.XLM_SAC,
    walletWasmHashHex: WALLET_WASM_HASH,
    relayerPublicKey,
    chestInfo: (id) =>
      readChest(id)
        .then((ch) => ({ token: ch.token, creator: ch.creator }))
        .catch(() => null),
    allow: c.IS_MAINNET ? { ids: c.ALLOWED_CHEST_IDS, creators: c.CREATOR_ALLOWLIST } : undefined,
    // mainnet creating on registry v2 with both v2 ids configured: v2 is open to any creator (v1 keeps the allowlist)
    openV2: openV2(c) ? true : undefined,
    // topes de la beta solo en mainnet (testnet sigue sin topes de premio ni de plazo); v1 keeps the beta caps
    createLimits: c.IS_MAINNET ? limitsFrom(c.CAPS_V1) : undefined,
    createLimitsV2: c.IS_MAINNET ? limitsFrom(c.CAPS) : undefined,
  });
  // El deploy de wallet llega con la fee "clamped" del cliente: su tope se aplica tras simular (ver route).
  if (v.ok && v.kind !== "wallet_deploy" && v.resourceFee > relayMaxFee(c, v.kind)) {
    return { ok: false, reason: "resource fee above the relayer cap" };
  }
  return v;
}

/** Secretos del relayer POR RED: nunca se usa el de una red en la otra. */
export function relayerSecretFor(c: NetConfig): string | undefined {
  const v = c.IS_MAINNET ? process.env.RELAYER_SECRET_MAINNET : process.env.RELAYER_SECRET;
  return v?.trim() || undefined;
}
