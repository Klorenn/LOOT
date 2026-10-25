/**
 * Factory (one contract per chest) config. Source of truth: deployments/factory-testnet.json,
 * mirrored by @chestzk/sdk CONTRACTS. Kept apart from lib/config.ts on purpose.
 * treasury: real testnet treasury; mainnet will differ (per-network config).
 */
import { CONTRACTS, FEES } from "@chestzk/sdk";

export const FACTORY = {
  address: CONTRACTS.factory,
  chestWasmHash: CONTRACTS.chestWasmHash,
  verifier: CONTRACTS.verifier,
  token: CONTRACTS.xlm,
  treasury: CONTRACTS.treasury,
  fees: FEES,
} as const;

/** Chest ids in the factory world are contract addresses (legacy chests are numbers). */
export function isChestAddress(id: string): boolean {
  return /^C[A-Z2-7]{55}$/.test(id);
}
