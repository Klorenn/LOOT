# LOOT testnet dry-run of the reproducible release (2026-12-03)

Network: Stellar TESTNET only (passphrase `Test SDF Network ; September 2015`, RPC https://soroban-testnet.stellar.org, passphrase confirmed via `getNetwork` before any deploy). No mainnet identity or key was used.
Deployer: stellar-cli identity `loot-v2-throwaway` (testnet, public key GADNYHTC5RSY4WGE2NOMNPKNQ3EDVL7Q4NPKIUEHGUW55DXT6ND5I2PP). Test actors (creator, relayer, player, thief) were fresh in-process keypairs funded by Friendbot; no secret was printed or stored.

## Release assets (downloaded with `gh release download`, account Klorenn)

| Release | Asset | sha256 | Expected | Result |
|---|---|---|---|---|
| `contracts-v0.1.0_contracts_verifier_mainnet_chestzk-verifier_pkg0.1.0_cli28.1.0` | `chestzk-verifier_v0.1.0.wasm` | ee6eb34a90fd27df4faeb927f1ba497078fb6f7932f29d04fdba9e4eac5afee4 | same | MATCH |
| `contracts-v0.1.0_contracts_chest_chestzk-chest_pkg0.1.1_cli28.1.0` | `chestzk-chest_v0.1.1.wasm` | 27e89b64277bd4179af56d69e27a379dfc9433c832f9c476baee49a424e0633c | same | MATCH |

`gh attestation verify` was not run in this dry-run (hashes only).
Ceremony zkey used for proofs: `chest_final.zkey` sha256 aae29cb3...32a0 (matches `SHA256SUMS`); circuit wasm from `circuits/ceremony/release-2026-10-26/app/zk/chest.wasm`.

## Deployed contracts (testnet)

| Contract | ID | Explorer |
|---|---|---|
| Verifier | `CCV2LVDWZFD5OV6SKO3IEOVCNWRZSXTZ2PDTTOSKR6RU7RISFOTJYSXV` | https://stellar.expert/explorer/testnet/contract/CCV2LVDWZFD5OV6SKO3IEOVCNWRZSXTZ2PDTTOSKR6RU7RISFOTJYSXV |
| Registry v2 | `CARRRV4CE3C2KRTGVUGAW4WH6ET63GIAZ32Z4LOAKIE32OELTYW7FK5O` | https://stellar.expert/explorer/testnet/contract/CARRRV4CE3C2KRTGVUGAW4WH6ET63GIAZ32Z4LOAKIE32OELTYW7FK5O |
| Native XLM SAC (testnet) | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` | https://stellar.expert/explorer/testnet/contract/CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC |

Registry constructor: `--verifier CCV2...SXV --token CDLZ...CYSC` (same args as `scripts/mainnet/deploy-registry.sh`; the script hardcodes the mainnet SAC only for its mainnet check, testnet derives the SAC via `stellar contract id asset --asset native`).

Note: the deploy was done with direct `stellar contract upload/deploy` rather than `deploy-registry.sh --execute`, which requires a verifier record in `deployments/` and would write a new tracked-dir file. Same wasm, same constructor args.

| Step | Tx hash |
|---|---|
| Verifier wasm upload | [f927fed4c3f356e966e7c74a92c7b2288026715336bd97abf36fa5599cedb870](https://stellar.expert/explorer/testnet/tx/f927fed4c3f356e966e7c74a92c7b2288026715336bd97abf36fa5599cedb870) |
| Verifier deploy | [44f3369917237b8e4ae4510a3a9938e2674a71bdd6d5152191a787d95a8a1a5d](https://stellar.expert/explorer/testnet/tx/44f3369917237b8e4ae4510a3a9938e2674a71bdd6d5152191a787d95a8a1a5d) |
| Registry wasm upload | [9ac4428acff25d1516e08ffb21922fb5ec082fcabbd34f71753b7a60ed0136a1](https://stellar.expert/explorer/testnet/tx/9ac4428acff25d1516e08ffb21922fb5ec082fcabbd34f71753b7a60ed0136a1) |
| Registry deploy + constructor | [f2a7216df0672f2c00dea9d07831f58858795e6d9cee82ea276435e2c16c1dba](https://stellar.expert/explorer/testnet/tx/f2a7216df0672f2c00dea9d07831f58858795e6d9cee82ea276435e2c16c1dba) |

Post-deploy read-only checks (all PASS): verifier `vk_fingerprint()` = `79408e0a231b5e2c6c2e82e68ea6007ee33f79a818ab92cca6bda4141e98aa9e` (equals the ceremony vk_sha256); registry `verifier()` = verifier id, `token()` = native SAC, `version()` = 2.

## Functional checks

Driver: scratchpad script adapted from `app/scripts/e2e-claim-auth.mjs` (same `@findloot/chest` SDK calls), zkey switched to `multiparty-2026-12/chest_final.zkey`. Tracked files were not modified. Claims are player-signed (`recipient.require_auth`), relayer-paid.

| # | Check | Expected | Result | Evidence |
|---|---|---|---|---|
| 1 | Create capped chest (1 XLM x 3, +1h) | ok | PASS | chest 1, [f6772335...3019](https://stellar.expert/explorer/testnet/tx/f67723354c90536c3bef878f8797e4234a8d9d671cfc8c9cfb41907e31f43019) |
| 2 | Valid claim, real proof from ceremony zkey | ok, player +1 XLM | PASS | [1e6a9770...3197](https://stellar.expert/explorer/testnet/tx/1e6a97708d6188aa118cd50c2779438e24cc778c2e3109fa17456d8954953197), ledger 6049238, player 10000 -> 10001 XLM |
| 3 | Replay same proof, same recipient | `#16 AlreadyClaimed` | PASS | rejected at simulation |
| 4 | Used proof replayed by a different address | `#5 NullifierUsed` | PASS | rejected at simulation |
| 5 | Stolen unused proof (bound to player) submitted by thief, thief signs | `#6 InvalidProof` | PASS | chest 2 ([256f7987...b8b](https://stellar.expert/explorer/testnet/tx/256f7987ee8d431b17dbcee8c92dd220d8b3fd07c845f774039f36c5aa2419b8)); rejected at simulation |
| 6 | Victim still claims chest 2 after the theft attempt | ok | PASS | [07f4514c...0b1b](https://stellar.expert/explorer/testnet/tx/07f4514c00057625e70378a370935543fd109b88a019d75a8561bd6386020b1b) |
| 7 | Over-cap: 51 XLM x 1 | `#17 FundingCapExceeded` | PASS | simulation |
| 8 | Over-cap: 20 XLM x 3 = 60 XLM | `#17` | PASS | simulation |
| 9 | Over-cap: i128 overflow product (2^126 x 4) | `#17` | PASS | simulation |
| 10 | Boundary: exactly 50 XLM x 1 | ok | PASS | chest 3, [7172e400...7a7b](https://stellar.expert/explorer/testnet/tx/7172e400802149dcf066fa4288d6b1b5e966b15cfd56827fb2ac375343b37a7b) |
| 11 | Deadline now + 31 days | `#15 BadDeadline` | PASS | simulation |
| 12 | Deadline = 0 (never expires) | `#15` | PASS | simulation |
| 13 | Deadline in the past | `#15` | PASS | simulation |
| 14 | Boundary: deadline now + 29 days | ok | PASS | chest 4, [61c7232a...778e](https://stellar.expert/explorer/testnet/tx/61c7232a4ca802ff259f241c8610e01573ec20c4323f1597cbdd0ac0e68b778e) |

Result: 14/14 PASS. The deployed v0.1.1 release wasm enforces the 50 XLM total cap, the 30-day deadline bound and the per-address/nullifier/proof-binding guards.

Caveats:
- Rejections (3, 4, 5, 7-9, 11-13) are contract errors surfaced by the SDK at simulation, so there is no on-chain failed tx hash for them. The error codes are the contract's own `Error` values.
- Check 4 shows the guard order: `Claimed` (#16) is checked before `Nullifier` (#5), and proof verification (#6) comes last; the stolen-proof case therefore needs a fresh, unused proof to reach #6.
- Not exercised: `close_chest`, sets (`create_set` / `create_chest_in_set`), expiry on claim, `SoldOut`, `WrongToken`.
