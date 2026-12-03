import type { NetConfig } from "./network";

type V2Cfg = Pick<NetConfig, "IS_MAINNET"> & {
  CREATE_VERSION?: 1 | 2;
  REGISTRY_V2?: { chest: string; verifier?: string };
};

/**
 * THE one flag for open self-serve use of registry v2 on mainnet: creating on v2 (MAINNET_REGISTRY_VERSION=2) with
 * BOTH v2 ids configured and valid (MAINNET_REGISTRY_V2_ID and MAINNET_VERIFIER_V2_ID). A staged v2 id alone opens
 * nothing. Always false on testnet (testnet is not restricted, so it never needs the flag).
 */
export const openV2 = (c: V2Cfg): boolean =>
  c.IS_MAINNET && c.CREATE_VERSION === 2 && !!c.REGISTRY_V2?.chest && !!c.REGISTRY_V2?.verifier;

/**
 * Release gate: chest sets, registry v2, the persistent relay limits and the answer-strength check are active on
 * testnet and, on mainnet, only when `openV2` is on. Otherwise mainnet behaves as it did before they existed.
 */
export const testnetFeatures = (c: V2Cfg): boolean => !c.IS_MAINNET || openV2(c);
