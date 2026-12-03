/**
 * Loot SDK v2: create, read and claim ZK puzzle chests on Stellar (registry v2, XLM).
 * See the README for Node and browser quickstarts.
 */
export { networks, LEGACY_V1, resolveNetwork, requireMainnetDeployment, provingAssets } from "./config.js";
export type { NetworkConfig, NetworkName, ProvingAssets } from "./config.js";

export { normalizeAnswer, answerToField, randomSalt } from "./answer.js";
export {
  ARGON2ID_V1,
  KDF_ARGON2ID_V1,
  UnknownKdfError,
  argon2idAnswerField,
  deriveAnswerField,
  parseKdf,
  saltBytes,
} from "./kdf.js";
export type { Kdf } from "./kdf.js";
export { poseidon2, fieldToHex, fingerprintAnswer } from "./poseidon.js";

export { V2_REF_OFFSET, refOf, splitRef, groupIdOf, circuitChestId, recipientField } from "./ids.js";
export type { RegistryVersion } from "./ids.js";

export { snarkToContractProof, proveClaim } from "./proof.js";
export type { Asset, ChestProofHex, ProveClaimInput, ProveClaimResult } from "./proof.js";

export { ChestError, CONTRACT_ERRORS, contractErrorCode, toChestError, tryChestError } from "./errors.js";

export { createRegistryClient } from "./registry.js";
export type { RegistryClient, RegistryClientOptions } from "./registry.js";
export { Client as RegistryV2Client, Errors as RegistryErrors } from "./v2.js";
export type { Chest, Proof } from "./v2.js";

export {
  AUTH_VALID_LEDGERS,
  ClaimSimulationError,
  buildClaimTxWithAuth,
  checkClaimAuthEntry,
  claimArgsToScVals,
  contractCodeFromDiagnostics,
  prepareClaimAuth,
  sendAndWait,
  signClaimAuthEntry,
} from "./claim-auth.js";
export type { ClaimArgs, TxOpts } from "./claim-auth.js";

export { claimChest } from "./claim.js";
export type { ClaimChestInput, ClaimChestResult } from "./claim.js";
