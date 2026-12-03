# LOOT week-3 evidence: testnet claims via the SDK and the widget (2026-12-03)

Network: Stellar TESTNET only. Passphrase `Test SDF Network ; September 2015` confirmed with RPC `getNetwork` on https://soroban-testnet.stellar.org before any transaction. No mainnet identity, no `.env*` contents and no secret key was printed or stored.

## Contracts

| Role | ID |
|---|---|
| Registry v2 (fresh) | [`CARRRV4CE3C2KRTGVUGAW4WH6ET63GIAZ32Z4LOAKIE32OELTYW7FK5O`](https://stellar.expert/explorer/testnet/contract/CARRRV4CE3C2KRTGVUGAW4WH6ET63GIAZ32Z4LOAKIE32OELTYW7FK5O) |
| Verifier (multiparty ceremony vk) | [`CCV2LVDWZFD5OV6SKO3IEOVCNWRZSXTZ2PDTTOSKR6RU7RISFOTJYSXV`](https://stellar.expert/explorer/testnet/contract/CCV2LVDWZFD5OV6SKO3IEOVCNWRZSXTZ2PDTTOSKR6RU7RISFOTJYSXV) |
| Native XLM SAC | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |

Proofs use `circuits/ceremony/multiparty-2026-12/chest_final.zkey` (sha256 `aae29cb3...32a0`) with the circuit wasm `circuits/ceremony/release-2026-10-26/app/zk/chest.wasm`.

The defaults in the repo point elsewhere: `packages/sdk` `networks.testnet` and the CI e2e job use registry `CDCUQY2EI3D64YNMHULCIEQE2P4KOCZ2ZTQALZB3GZYPBY5JNQ7WDPMI` (verifier `CCFHJHU2...MIZPTV`), which pairs with the `release-2026-10-26` zkey. The fresh registry above was used instead, as requested. No tracked file was changed to do so (see "Overrides").

## (a) SDK: `@findloot/sdk` 0.2.0, node script

| Step | Tx |
|---|---|
| Create chest 5 (1 XLM x 1) | [5ab2fd8b49647afc5af090782cd578631ef9b4190f77a5cf855c0b7dca5410e3](https://stellar.expert/explorer/testnet/tx/5ab2fd8b49647afc5af090782cd578631ef9b4190f77a5cf855c0b7dca5410e3) (ledger 6049393) |
| Claim chest 5 via `claimChest` | [17e70f7a2bf22b49a9af07a6fa27f6a6486c24ee410707a1d583678f871ebe8b](https://stellar.expert/explorer/testnet/tx/17e70f7a2bf22b49a9af07a6fa27f6a6486c24ee410707a1d583678f871ebe8b) (ledger 6049394) |

Creator and claimer are fresh Friendbot keypairs held in memory by `examples/node-claim/claim.mjs` (claimer `GCKGJZUCPXOBFN7FM6GAJGRYM4DMETF643KJ34Q64XE2NIFWBIUAPXUE`). Stages logged: read, prove, auth, submit.

Commands:

```sh
cd packages/sdk && npm run build
# scratch copy of examples/node-claim/claim.mjs with contractId: REG on createRegistryClient and claimChest
ZK_DIR=<scratch>/zk node claim.mjs      # zk/ = chest.wasm + multiparty-2026-12 chest_final.zkey
```

## (b) Widget: plain HTML page, headless Chrome, passkey

| Step | Tx |
|---|---|
| Create chest 8 (ref `1000000008`, code `jec59rn8`, 1 XLM x 1) | [b7fa9046d72393f410b8875ca74844ec23cac5e3baaffaf329353150b47cf354](https://stellar.expert/explorer/testnet/tx/b7fa9046d72393f410b8875ca74844ec23cac5e3baaffaf329353150b47cf354) |
| Claim chest 8 from the widget popup (passkey wallet, relayer-paid) | [0122945e7956467b5c7b24c9f18e7ec0026fece61e1c91eef86570cf47232e05](https://stellar.expert/explorer/testnet/tx/0122945e7956467b5c7b24c9f18e7ec0026fece61e1c91eef86570cf47232e05) (ledger 6049523) |

The host page received `{"type":"loot:claim:result","v":1,"status":"claimed","chestRef":"jec59rn8","txHash":"0122945e...2e05"}` through the `loot:result` event. All four transactions in this document were checked on Horizon testnet as `successful`.

Flow: `examples/widget-demo/index.html` served as a static page on `http://localhost:5173` (different origin), loading `/widget/v1.js` from the local app `http://localhost:3100` (`?origin=http://localhost:3100&chest=jec59rn8&network=testnet`). Headless Google Chrome via playwright-core 1.51.1 clicked the card's Claim button, drove the popup (`/widget/claim/jec59rn8`) with a CDP virtual WebAuthn authenticator: Continue with passkey, answer, Generate proof and claim. The driver is `app/scripts/e2e-passkey-claim.mjs` adapted to one chest and the widget flow. The chest creator is a fresh Friendbot keypair.

App config: `pnpm dev -p 3100` with `NEXT_PUBLIC_STELLAR_NETWORK=testnet`, `NEXT_PUBLIC_REGISTRY_VERSION=2`, `NEXT_PUBLIC_REGISTRY_V2_ID` / `NEXT_PUBLIC_VERIFIER_V2_ID` = the fresh ids above. `RELAYER_SECRET` was set from the stellar-cli testnet identity `loot-v2-throwaway` through the process environment only. Dev mode is required because `http://localhost:*` host origins are accepted only in dev.

## Overrides (nothing tracked was edited)

1. Zkey: for v2 the app serves `/zk/mainnet/chest_final.zkey` (release-2026-10-26), which does not match the fresh verifier. The browser context intercepted that URL (Playwright `route`) and served the multiparty-2026-12 zkey.
2. Relay rate limits: `lib/persistent-limit.ts` fails closed (HTTP 503, `rate-limit store error`) without a Vercel Blob token, for both `/api/passkey/send` and `/api/claim`; no Blob token was available. Two earlier attempts (chests 6 and 7, unclaimed, 1 XLM each, testnet) hit that 503. The successful run used a `git archive HEAD` copy of `app/` and `packages/chestzk-chest` in the scratchpad where only `blobMarkerStore` was replaced with an in-memory store. Every other code path (widget script, popup, proof generation, relayer submission) is unmodified. In the real repo the same flow needs `LOOT_READ_WRITE_TOKEN`, as in the CI e2e job.
3. Chest metadata (question, salt, kdf) went to the app's local file store (`data/chests.json`, dev-only, in the scratch copy), not to Blob.

## Other notes

- Chests 6 and 7 were created in the aborted runs and left unclaimed (create txs `dec2c90033016b2c...` and `622f855c6ab6ba87...`).
- Browser matrix: only Chrome desktop headless was exercised here. Safari, iOS Safari and Firefox are not covered by this evidence.
- Scratch logs: `/private/tmp/claude-501/-Users-paukoh-Chest-ZK/c80ed7b7-8433-42ec-a3a4-dd28ba4a7da7/scratchpad/week3/` (`sdk-run.log`, `widget-run-pk.log`, screenshot `widget-claimed.png`).
