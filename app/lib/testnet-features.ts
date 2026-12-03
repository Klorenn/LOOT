import type { NetConfig } from "./network";

/**
 * Release gate: chest sets, registry v2, the persistent relay limits and the answer-strength check ship active on
 * testnet only. On mainnet every one of them is off, so mainnet behaves as it did before they existed.
 * One switch: mainnet gets them all as soon as registry v2 is configured for it (MAINNET_REGISTRY_V2_ID, lib/network.ts);
 * without that id mainnet behaves exactly as before.
 */
export const testnetFeatures = (c: Pick<NetConfig, "IS_MAINNET"> & { REGISTRY_V2?: { chest: string } }): boolean =>
  !c.IS_MAINNET || !!c.REGISTRY_V2?.chest;
