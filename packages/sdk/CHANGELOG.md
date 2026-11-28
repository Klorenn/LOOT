# Changelog

## 0.2.0

### Added
- Registry v2 support: `networks.testnet` / `networks.mainnet` (passphrase, rpcUrl, horizonUrl, registryV2, verifier, xlm). Mainnet `registryV2` and `verifier` are `null`; calls that need them throw a clear error.
- Isomorphic answer layer (no `Buffer`): `deriveAnswerField` with kdf `"v1"` and `"argon2id-v1"` (hash-wasm), `parseKdf`, `UnknownKdfError` (unknown kdf throws, never hashes), `randomSalt`, `saltBytes`.
- `fingerprintAnswer(answer, salt, kdf?)` now takes the kdf (default `"v1"`).
- Registry v2 bindings and claim-auth helpers inside the SDK: `createRegistryClient`, `prepareClaimAuth`, `signClaimAuthEntry`, `checkClaimAuthEntry`, `buildClaimTxWithAuth`, `sendAndWait`, `claimArgsToScVals`.
- `proveClaim` (snarkjs) accepting file path, URL or bytes for the wasm and zkey; returns contract-ready proof bytes, nullifier and public signals. `snarkToContractProof`.
- `claimChest`: read, derive, prove, sign the recipient auth entry, submit; optional separate `feePayer`.
- Named contract errors (`ChestError`: AlreadyClaimed, SoldOut, InvalidProof, ...).
- Id helpers: `refOf`, `splitRef`, `groupIdOf`, `circuitChestId`, `recipientField`.
- vitest suite and `examples/node-claim`.

### Changed
- Everything defaults to registry v2 on testnet.
- Depends on `snarkjs`, `hash-wasm` and `buffer`; no longer depends on `@findloot/chest`.

### Breaking
- Removed `NETWORK`, `CONTRACTS`, `DEFAULT_AMOUNT_PER_SLOT_STROOPS`, `createChestClient`, `networks` (v1 bindings) and the re-exports of `@findloot/chest`. The v1 testnet ids remain as `LEGACY_V1` for reference only; the SDK no longer talks to registry v1.
- `answerToField`-only answers (SHA-256) fail on argon2id chests: pass the chest's `kdf`.
- `networks` now means the network configs (it used to be the v1 bindings object).
