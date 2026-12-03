# LOOT week 2 close-out (Instawards Deliverable 1)

Week 2 "done when" from [docs/instawards-sow.md](../instawards-sow.md): mainnet contracts are live, their verifying key fingerprint matches the transcript, and CI runs the negative tests on the ceremony fixture plus the e2e and Scout jobs.

| Item | Status | Evidence |
|---|---|---|
| Contribution window closed | Done (2026-11-30) | [TRANSCRIPT.md](../../circuits/ceremony/multiparty-2026-12/TRANSCRIPT.md) |
| Announced beacon applied (drand round 6691286 + Stellar ledger 65785400) | Done (2026-12-02T12:43Z) | [BEACON.md](../../circuits/ceremony/multiparty-2026-12/BEACON.md), `chest_final.zkey` sha256 `aae29cb3…32a0` |
| Transcript published | Done | [TRANSCRIPT.md](../../circuits/ceremony/multiparty-2026-12/TRANSCRIPT.md), [SHA256SUMS](../../circuits/ceremony/multiparty-2026-12/SHA256SUMS) |
| Verifier built from the ceremony key, fixture regenerated | Done | vk sha256 `79408e0a231b5e2c6c2e82e68ea6007ee33f79a818ab92cca6bda4141e98aa9e`, [proof.json](../../circuits/ceremony/multiparty-2026-12/proof.json) |
| Testnet dry-run | Done, 14/14 PASS | [TESTNET-DRYRUN.md](../../circuits/ceremony/multiparty-2026-12/TESTNET-DRYRUN.md) |
| Scout job in CI, no High findings | Done, 0 Critical / 0 High | [SCOUT-REPORT.md](../../circuits/ceremony/multiparty-2026-12/SCOUT-REPORT.md) |
| e2e claim-auth job in CI | Done | CI job `e2e` |
| Green CI run: negative tests on the ceremony fixture + e2e + Scout | Done | [run 47039972040](https://github.com/Klorenn/LOOT/actions/runs/47039972040) on `444c16d`: jobs `contracts`, `e2e`, `scout`, `app` all success |
| Review of cap checks, overflow handling and open creation | Done (see below) | [SECURITY-REVIEW.md](../../circuits/ceremony/multiparty-2026-12/SECURITY-REVIEW.md), [KUYFI-REPORT.md](../../circuits/ceremony/multiparty-2026-12/KUYFI-REPORT.md) |
| Reproducible build, source-verified on stellar.expert, hashes in README | Done | release `contracts-v0.1.0`, [README](../../README.md#contracts) |
| Verifier on mainnet | Done (2026-12-03) | [`CBYK5HUB…6RJ`](https://stellar.expert/explorer/public/contract/CBYK5HUBYYZ4X7ZK2DPDS3Y7VK2WD7QXM4V7UUJMSHFMFMRFBP7RW6RJ), [deployments/verifier-mainnet.json](../../deployments/verifier-mainnet.json) |
| Registry v2 on mainnet | Done (2026-12-03) | [`CDPSTFC4…JETD`](https://stellar.expert/explorer/public/contract/CDPSTFC4LEYHR2UEPK3APZCJQJNPY6XEPWCWVPKRBYUCNDTUR2G7JETD), [deployments/registry-v2-mainnet.json](../../deployments/registry-v2-mainnet.json) |
| On-chain `vk_fingerprint()` equals the transcript vk sha256 | Done | `79408e0a…aa9e`, checked post-deploy (TESTNET-DRYRUN.md and the mainnet deploy record) |

## Review

No Stellar Chile developer outside the team was available to review before the deploy. The review used instead:

1. A fresh-context review agent run over `contracts/chest` at commit `da1d57d`, covering every SOW review item (cap checks, overflow handling, open creation and close rules, claim path, storage/TTL). Result: 0 Critical, 0 High, 0 Medium, 4 Low, 6 Info. [SECURITY-REVIEW.md](../../circuits/ceremony/multiparty-2026-12/SECURITY-REVIEW.md)
2. A Kuyfi black-box scan of the identical release bytecode on testnet: 0 findings. [KUYFI-REPORT.md](../../circuits/ceremony/multiparty-2026-12/KUYFI-REPORT.md)
3. Fresh-context agent review of the app open-creation change (PR #26), four rounds until no blocking finding remained.

This is not an independent human or third-party audit. The final report states that.

## Ceremony size

4 contributors, 3 of them outside Loot and Tellus Cooperative. That meets the SOW minimum (3 outside the team) and misses the target (8 total, 5 outside). The final report states that.
