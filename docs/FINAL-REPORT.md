# LOOT Instawards final report

Sprint: Instawards Chile (Tellus Cooperative and Stellar Chile), 30 days, ending 2026-12-05. Scope: [docs/instawards-sow.md](instawards-sow.md).

Short version: both deliverables shipped on Stellar mainnet. The multi-party ceremony ran, the verifier built from its key and registry v2 are live and source-verified, anyone can create a chest, an outside wallet created one, an outside player claimed a mainnet chest through the widget, a stolen proof and both cap violations were rejected on-chain, and `@findloot/sdk@0.2.0` and `@findloot/widget@0.1.0` are on npm. The gaps are listed at the end, without softening.

## Deliverable 1 — Multi-party trusted setup + registry v2 on mainnet + self-serve creation

| Item | Status | Evidence |
|---|---|---|
| Multi-party ceremony with an announced beacon | Done. 4 contributors (3 outside the team), beacon drand round `6691286` + Stellar ledger `65785400` | [TRANSCRIPT.md](../circuits/ceremony/multiparty-2026-12/TRANSCRIPT.md), [BEACON.md](../circuits/ceremony/multiparty-2026-12/BEACON.md) |
| Verifier from the ceremony key on mainnet | Done. `vk_fingerprint()` = `79408e0a…aa9e`, equal to the transcript | [`CBYK5HUB…6RJ`](https://stellar.expert/explorer/public/contract/CBYK5HUBYYZ4X7ZK2DPDS3Y7VK2WD7QXM4V7UUJMSHFMFMRFBP7RW6RJ) |
| Registry v2 on mainnet | Done. No allowlist, 50 XLM per chest, 30-day deadline, native XLM only, no admin | [`CDPSTFC4…JETD`](https://stellar.expert/explorer/public/contract/CDPSTFC4LEYHR2UEPK3APZCJQJNPY6XEPWCWVPKRBYUCNDTUR2G7JETD) |
| Reproducible build, source-verified on stellar.expert, hashes in README | Done | release `contracts-v0.1.0`, [README › Contracts](../README.md#contracts) |
| Open creation in app and relayer (quiz chests, argon2id, relay limits on mainnet) | Done (#26), with the 1,000 XLM soft stop | [MAINNET-REGISTRY.md](MAINNET-REGISTRY.md) |
| Chest created by a wallet outside the allowlist | Done. Chest 2 by `GCLIUGHW…DGPN` | [week3-external-creator.md](evidence/week3-external-creator.md) |
| Over-cap and over-deadline chests rejected on mainnet (simulation skipped) | Done. `#17` and `#15` | [week4-mainnet-negative-txs.md](evidence/week4-mainnet-negative-txs.md) |
| Stolen proof rejected on mainnet (simulation skipped) | Done. `#6 InvalidProof` | [week4-mainnet-negative-txs.md](evidence/week4-mainnet-negative-txs.md) |
| Panel lists and closes v2 chests | Done in week 1 on testnet (`/panel`). On mainnet `/panel` and the close API are disabled (see gaps), so v2 chest 1 was closed by its creator signing `close_chest(1)` with Freighter from a local page | close tx [`87190000…5680`](https://stellar.expert/explorer/public/tx/87190000162422870f7d811a4c11c524161cc2a80becc5fbb3372cf3d8e45680) (ledger 65803233, `closed: true`) |
| CI: negative tests on the ceremony fixture, e2e claim-auth job, Scout job | Done. 0 Critical / 0 High | [CI run](https://github.com/Klorenn/LOOT/actions/runs/47039972040), [SCOUT-REPORT.md](../circuits/ceremony/multiparty-2026-12/SCOUT-REPORT.md) |
| Review of cap checks, overflow handling and open creation | Done by a fresh-context review agent plus Kuyfi, not by an outside developer (see gaps) | [SECURITY-REVIEW.md](../circuits/ceremony/multiparty-2026-12/SECURITY-REVIEW.md), [KUYFI-REPORT.md](../circuits/ceremony/multiparty-2026-12/KUYFI-REPORT.md), [week2-close.md](evidence/week2-close.md) |

## Deliverable 2 — SDK v2 + embeddable widget

| Item | Status | Evidence |
|---|---|---|
| `@findloot/sdk@0.2.0`: registry v2 (sets, quiz, two-phase claim with `recipient.require_auth()`), argon2id, mainnet + testnet config, types and tests | Published 2026-12-03 | [npm](https://www.npmjs.com/package/@findloot/sdk/v/0.2.0), [CHANGELOG](../packages/sdk/CHANGELOG.md) |
| `@findloot/widget@0.1.0`: one script tag, findloot.xyz popup, `postMessage` result checked by origin, popup-blocked fallback | Published 2026-12-03 | [npm](https://www.npmjs.com/package/@findloot/widget/v/0.1.0), [CHANGELOG](../packages/widget/CHANGELOG.md) |
| SDK claims a v2 chest from a Node script (testnet) | Done | [week3-testnet-claims.md](evidence/week3-testnet-claims.md) |
| Widget claims a chest from a plain HTML page (testnet) | Done | [week3-testnet-claims.md](evidence/week3-testnet-claims.md) |
| **Mainnet claim from the demo page through the widget** | Done, by an outside player | [week4-widget-mainnet-claim.md](evidence/week4-widget-mainnet-claim.md), tx [`1c03afb2…7789`](https://stellar.expert/explorer/public/tx/1c03afb271b34f3222cd7623dd2a3aa1b791b1d140e92abe74e617d3b2817789) |
| `examples/widget-demo/` and the SDK Node script | Done | [examples/widget-demo](../examples/widget-demo), [examples/node-claim](../examples/node-claim) |
| Updated `/sdk` guide | Done | [findloot.xyz/sdk](https://www.findloot.xyz/sdk) |
| Browser test matrix and iOS Safari recording | Partial. Chrome desktop: card, popup and a real mainnet claim (Freighter); headless Chromium: card, popup, `cancelled` on close. Safari desktop, iOS Safari and Firefox: not run. No iOS Safari recording (see gaps) | [examples/widget-demo/README.md](../examples/widget-demo/README.md) |

## Protocol 30 check

Protocol 30 is live on both networks (`getLatestLedger` reports `protocolVersion: 30` on mainnet and testnet, 2026-12-03). Everything in this report on mainnet ran on protocol 30: the verifier and registry v2 deploy, both chest creations, the widget claim and the three negative transactions. The contract tests and the testnet passkey e2e ran green on [CI run 47039972040](https://github.com/Klorenn/LOOT/actions/runs/47039972040) (2026-12-03, testnet on protocol 30). The app needed `@stellar/stellar-sdk` 16.4.x to read the protocol 30 ledger XDR; that fix shipped in v0.1.2.

## Mainnet exposure

1 XLM total on 2026-12-03 13:00 UTC: registry v2 holds 1 XLM (chest 2, open); registry v1 holds 0 after its last open chest was closed and 11 XLM refunded to the creator (tx [`97d0a427…510e`](https://stellar.expert/explorer/public/tx/97d0a427ab96f212ce7d51308bc5b67f7f76ac2e01c1cd251b92811bfe37510e)). Weekly reports: [exposure-2026-12-03.md](evidence/exposure-2026-12-03.md).

## Mainnet XLM spent by the maintainer

About 26.8 XLM for the verifier and registry v2 wasm uploads and deploys, 0.0085 XLM for the negative transactions, 2 XLM locked in demo chests, plus relayer fees. The relayer keeps being funded by the maintainer after the sprint.

## Support requests

0 support requests during the sprint. The 9 h budgeted for integration support had no external integrator to support; per the SOW they went to the widget demo and browser tests.

## Gaps against the SOW

- **External review.** No Stellar Chile developer outside the team reviewed the code. A fresh-context review agent reviewed registry v2 (0 Critical/High/Medium, 4 Low) and Kuyfi scanned the bytecode on testnet (0 findings). This is not an independent human audit.
- **Ceremony size.** 4 contributors, 3 outside the team: the minimum is met, the target (8 total, 5 outside) is not.
- **Chapter Discord invitation.** Not posted. The chest from an outside wallet was arranged directly.
- **No mainnet close in the app.** On mainnet `/panel` redirects to `/dashboard` and `/api/chests` and the close route answer "not available on mainnet". Creators close with any wallet calling `close_chest`; the v2 close above was signed with Freighter from a local page. `/dashboard` also labelled a closed v1 chest (19/30 claims, closed and refunded at 12:43 UTC on 2026-12-03, 3 minutes before the screenshot) as "Claimed" instead of "Closed"; its 0 XLM escrow was correct. The label is fixed in v0.1.5.
- **Browser coverage.** The widget was tested on Chrome desktop only (plus headless Chromium). Safari desktop and iOS Safari, which the SOW lists as supported in 0.1.0, were not run, and there is no iOS Safari screen recording. Firefox (best-effort) was not run.
- **Widget demo is not hosted publicly.** The mainnet widget claim ran from `examples/widget-demo` served on the maintainer's computer (a different origin from findloot.xyz).

Known limitations after the sprint: [LIMITATIONS.md](LIMITATIONS.md).

## Releases

- [v0.1.1](https://github.com/Klorenn/LOOT/releases/tag/v0.1.1), [v0.1.2](https://github.com/Klorenn/LOOT/releases/tag/v0.1.2), [v0.1.3](https://github.com/Klorenn/LOOT/releases/tag/v0.1.3), v0.1.4 (this week).
