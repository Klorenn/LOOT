# LOOT limitations (2026-12-03)

What LOOT does not do yet, or does with known trade-offs, at the end of the Instawards sprint. Read this before putting real funds in a chest.

## Security

- **No independent audit.** The circuit, the verifier and registry v2 have had no external or third-party audit. The evidence is a review by a fresh-context review agent ([SECURITY-REVIEW.md](../circuits/ceremony/multiparty-2026-12/SECURITY-REVIEW.md)), CoinFabrik Scout in CI ([SCOUT-REPORT.md](../circuits/ceremony/multiparty-2026-12/SCOUT-REPORT.md)), a Kuyfi black-box scan on testnet ([KUYFI-REPORT.md](../circuits/ceremony/multiparty-2026-12/KUYFI-REPORT.md)), unit and integration tests, and the mainnet negative transactions ([week4-mainnet-negative-txs.md](evidence/week4-mainnet-negative-txs.md)). The SOW asked for a PR review by a Stellar Chile developer outside the team; none was available, so the agent review stands in for it.
- **Accepted worst case.** Registry v2 has no admin, pause or upgrade path. A bug that allowed unauthorized claims could drain up to 50 XLM per open chest before it expires. If a bug is found, a new registry is deployed and creators recover unclaimed funds with `close_chest` once the chest's deadline passes (30 days at most).
- **Exposure limit is soft.** The relayer stops sponsoring new registry v2 chests if open funds would pass 1,000 XLM. Chests created by direct contract calls are bounded only by the contract (50 XLM per chest, 30-day deadline).
- **Trusted setup.** The multi-party ceremony had 4 contributors, 3 outside Loot and Tellus Cooperative. That meets the SOW minimum (3 outside) and misses its target (8 total, 5 outside). The proofs are sound as long as one contributor was honest and destroyed their randomness. The registry v1 chests on mainnet still use the earlier single-contributor key.
- **Answers are only as strong as the riddle.** A chest's fingerprint is public. argon2id slows down guessing, and the creation form blocks trivial answers and warns on weak ones, but a short or guessable answer can still be brute-forced offline.

## Contracts

- Native XLM only. Other tokens are rejected.
- 50 XLM maximum total per chest (`prize × max_claims`) and 30-day maximum deadline, both enforced on-chain.
- One claim per address per chest or set. Fresh addresses are not stopped: a player with many wallets who knows the answer can claim several places of a multi-claim chest.
- Unclaimed funds come back only through `close_chest` by the creator, after the deadline or once the chest is sold out.

## SDK (`@findloot/sdk` 0.2.0)

- Targets registry v2 only. Registry v1 chests need `@findloot/chest`.
- Default proving assets are fetched from `https://www.findloot.xyz/zk/…` (about 1 MB wasm plus the zkey). Pass your own `wasm` and `zkey` to avoid that dependency.
- A chest's salt and kdf are off-chain metadata (from the LOOT API for chests created in the app). Chests created by direct contract calls need the creator to share them.
- `examples/node-claim` runs on testnet only (it funds accounts with friendbot).

## Widget (`@findloot/widget` 0.1.0)

- The claim always runs in a findloot.xyz popup. Passkeys are bound to their domain, so there is no inline iframe mode yet.
- If the browser blocks the popup, the widget falls back to a link to the chest page.
- If the browser's LOOT network differs from the chest's, the popup asks the player to switch before claiming (one extra click).
- Browser coverage: see the matrix in [examples/widget-demo/README.md](../examples/widget-demo/README.md). Firefox is best-effort.
- No hosted public demo page: `examples/widget-demo` is meant to be served from your own origin.

## Operations

- **Closing a chest on mainnet is not in the app yet.** `/panel` and the close API are disabled on mainnet. The creator closes a chest by calling `close_chest(chest_id)` from any wallet (for example Freighter or `stellar contract invoke`). `/dashboard` can show a partially claimed, expired chest as "Claimed" and under-report the XLM in escrow.

- The relayer pays network fees for passkey accounts and sponsored claims. It is funded by the maintainer; if it runs dry, sponsored creation and gasless claims stop until it is refilled. Self-funded claims with a G-account wallet keep working.
- Chest metadata (question, salt, kdf) is stored by the app. If the app is down, chests stay safe on-chain and claimable through the SDK by anyone who has the metadata.
