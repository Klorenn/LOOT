# Loot — Soroban Security Audit Bank application package

Status: DRAFT, not ready to send. Loot is **not SCF-funded yet**, so it is **not eligible** today (see section 1).
Prepared: 2026-10-25. Measured against branch `integrate-factory`, commit `3dd6b634bb4f34c50939b7acfb20a3c14e809a20` (not a code freeze; not merged to `main`).

Markers: `TODO` = missing and must be done by the team. `[measured]` = counted from the repo or the testnet ledger on the date above. `[source]` = taken from a cited page.

---

## 1. Eligibility (read this first)

### What the program says

Sources (fetched 2026-10-25):
- Program page: https://stellar.org/grants-and-funding/soroban-audit-bank
- Launch post: https://stellar.org/blog/developers/soroban-security-audit-bank-raising-the-standard-for-smart-contract-security
- Official rules (SCF Handbook): https://stellar.gitbook.io/scf-handbook/supporting-programs/audit-bank/official-rules
- Handbook entry page: https://stellar.gitbook.io/scf-handbook/supporting-programs/audit-bank

Verbatim quotes available from the fetches (the fetch tool limits long quotes, so the rest is paraphrased and marked):
- Launch post: "Teams building financial protocols, high-dependency data services, high-traction dApps funded by the Stellar Community Fund are able to request an audit."
- Program page FAQ: "Projects funded through the Stellar Community Fund involving financial protocols".
- Official rules, Participant Eligibility: "Projects must pass KYC and sanction checks."
- Official rules: "Projects must have completed the development of the code portions within the audit scope" (and be close to mainnet, needing an audit within 4-6 weeks).
- Official rules: "Projects must have conducted extensive tests on their code and deployed it on Testnet for validation."
- Paraphrase of the same rules section: projects must have been funded by SCF; companies with other commercial SDF grants are not eligible; the project must be in an eligible priority category or meet non-priority traction criteria; the application must include results from one self-service tooling option (all vulnerabilities listed, plus a plan to fix critical/high/medium before the audit starts) and a STRIDE threat model; the team must stay responsive during the audit and be able to cover the co-pay.
- How to apply (program page, paraphrased): eligible SCF-funded projects get an email invite, or write to communityfund@stellar.org; questions go to sorobanaudits@stellar.org. Handbook entry page: "Fill out the application form for the Soroban Security Audit Bank received by email from the Stellar Community Fund." Projects not yet on SCF are told to start with the Stellar Community Fund.

Note: the handbook lists an "Audit Readiness Checklist", but neither page's text exposed its items. `TODO`: open the checklist in a browser and reconcile section 8 with it.

### Verdict

**Loot is not eligible right now.** Nothing in the repo or ROADMAP.md shows an SCF award (ROADMAP.md plans to apply for SCF v7.0 by end of November). The Audit Bank only accepts SCF-funded projects, and the application is by invitation/form received after funding. Do not send this package as an audit request yet. It is meant to be (a) prepared in advance and (b) sent once the team is funded and invited.

Other open questions for the SCF team (`TODO`, ask communityfund@stellar.org):
- Category fit. Loot is a prize-escrow primitive (funds held in escrow, ZK claim). The rules require a "priority category" (financial protocols, high-dependency data services, high-traction dApps) or non-priority traction criteria. Whether a prize/airdrop-escrow primitive counts as a "financial protocol" is the team's claim to make and SDF's call. Do not assume it.
- Whether SCF-funded status via an Instaward counts, or only Build Awards. The rules text we could read says "funded by SCF" without distinguishing.
- "Companies with other commercial SDF grants are not eligible": confirm the team has none.

### Path to eligibility

1. Request an invitation: indicate interest at https://communityfund.stellar.org/awards. A verified referral (alumni, ambassador, accelerator, partner) skips AI prescreening (source: https://stellar.org/blog/ecosystem/introducing-scf-v7). The hackathon ambassador/mentor referral is the cheapest route.
2. Track fit (SCF v7.0 tracks, same source): Open Track ("open to all builders, with no requirement to integrate a pre-defined building block"; community vote) fits a new primitive. Integration Track ("for teams integrating existing Stellar ecosystem building blocks"; delegate panel) is the alternative if the pitch is built around passkey wallets / existing building blocks. RFP Track does not fit unless an RFP matches. Instaward (up to $15K, regional ambassador, SDF approval) is a faster first funding step but does not by itself trigger the Audit Bank in any text we read (`TODO` confirm).
3. Build Award tranches (same source): 10% on award, 20% MVP, 30% Testnet, 40% verified mainnet launch + UX readiness. The Audit Bank page says projects "typically apply after completing the SCF Build testnet tranche", i.e. after the 30% milestone, with mainnet close.
4. Timeline (honest estimate, not a promise): the v7 pages give no fixed round calendar ("invitations to submit are issued on a rolling basis"). Last published dated round we could see (pre-v7, #39) ran abstract Jul 21 - Sep 1, build submission Sep 8-21, vote Oct 2-9, 2025. Realistic chain: submit in the next round after November, award 1-3 months later, testnet tranche reached, then Audit Bank: readiness review under 4 weeks, matching about 2 weeks, firm scheduling 3-6 weeks, audit 1-6 weeks (rules) or 2-8 weeks (program page). The audit therefore lands months after the Jan 2027 mainnet beta in ROADMAP.md. See section 9 for how to handle that gap.
5. Audit Bank process once eligible (official rules, paraphrased): Phase 1 intake form; Phase 2 readiness review (under 4 weeks: eligibility, threat modeling, documentation check, codebase maturity); Phase 3 scheduling with multiple quotes; Phase 4 pre-audit (2-3 weeks: automated tests, internal review); Phase 5 audit (1-6 weeks); Phase 6 post-audit fixes (ideally critical/high/medium within 20 business days, firm verifies); Phase 7 firm publishes the report.
6. Costs: 5% co-pay of the audit cost before the audit, refundable if critical/high/medium are fixed within 20 business days. Follow-ups: 20% (first) and 50% (second) before traction thresholds; 0% at $10M and $100M TVL. Firms listed on the program page: Certora, Halborn, Oak Security, OtterSec, Runtime Verification, Spearbit + Cantina, Veridise, Zellic. `TODO` budget the 5% (and the 20% for a second round after the circuit changes).

---

## 2. Project summary

**Loot** (formerly ChestZK; HackMeridian 2026): prize chests on Stellar protected by zero-knowledge proofs. A creator locks a prize schedule in a dedicated contract and publishes a puzzle question. A player proves knowledge of the answer with a Groth16 (BN254) proof, verified on-chain with Soroban's native BN254 host functions. The proof's public inputs bind the chest and the recipient, so a copied proof cannot pay anyone else, and a nullifier stops replaying the same proof.

- GitHub: https://github.com/Klorenn/LOOT
- Site: https://www.findloot.xyz
- npm: `@findloot/sdk` (`TODO` confirm: `packages/sdk/package.json` on this branch is named `loot` v0.2.0, so the scoped name is either unpublished or set at publish time)
- Network today: Stellar testnet only. Prize token: native XLM SAC.
- Stack: Circom + snarkjs Groth16 (`circuits/`), Soroban contracts in Rust (`contracts/`), Next.js app + relayer (`app/`), TypeScript SDK (`packages/sdk`).

### Team

| Role | Name | Handle / contact |
|---|---|---|
| Lead / contracts | `TODO` | `TODO` |
| ZK / circuits | `TODO` | `TODO` |
| Frontend / SDK | `TODO` | `TODO` |
| Security contact for the audit | `TODO` | `TODO` (must stay responsive through the audit, per the rules) |

KYC and sanctions checks are required by the rules: `TODO` identify the legal entity or individual who will pass them.

---

## 3. Audit scope

All paths relative to the repo root, on `integrate-factory` @ `3dd6b63`. LOC measured with `wc -l` (total) and `rg -c '^\s*[^/\s]'` (non-blank, non-comment-line); tokei is not installed. Wasm sizes: bytes of the **deployed** testnet wasm, fetched with `stellar contract fetch` on 2026-10-25 (the repo contains no committed wasm for the factory or chest-one, and release builds were not run for this document). The chest-one and factory fetched hashes match `deployments/factory-testnet.json`.

| Contract | Path | LOC total / code | Wasm bytes (deployed) | Public functions | External calls | Value at risk | Testnet address |
|---|---|---|---|---|---|---|---|
| ChestFactory | `contracts/factory/src/lib.rs` | 289 / 240 | 10,685 | 11: `__constructor`, `create_chest`, `close`, `chest_count`, `list_chests`, `get_config`, `set_fees`, `set_treasury`, `set_chest_wasm`, `propose_admin`, `accept_admin` | token `transfer` (creator to treasury, creator to chest); `deployer().deploy_v2`; `ChestClient.creator()` and `.close()` | None held: funds pass creator to chest inside `create_chest`. Admin can redirect fees and the wasm used for NEW chests | `CBKH5Z25DDQRGMJDXQWUADOND4DUM5CN4CVZOX7M3OFH2HL7KYFONRRV` (wasm hash `190e8873...a52a`) |
| ChestOne (one per chest) | `contracts/chest-one/src/lib.rs` | 318 / 238 | 11,983 | 9: `__constructor`, `accrue_fees`, `claim`, `close`, `next_prize`, `creator`, `get_info`, `balance`, `chest_field` | verifier `verify_proof` via `try_invoke_contract`; token `transfer` (to recipient, to treasury, refund to creator) | Sum of prizes + prepaid fee reserve of that chest. Up to 50 places; amounts chosen by the creator (no cap in the contract today) | One instance per chest, deployed by the factory (wasm hash `8cb9e457...72cc`). Examples: judge chest `CDNU6Q35QZP56ND5XWHKQTH3QPPEQWV4QXSYFTAXSRR2SZ6QHQBCL5HR`, attack-demo chest `CA2LAPG3EIALHEJHASSUPKXEIXXDT5GX3WADABYWHVK4LJPAVFN6BIJ2` |
| Groth16Verifier | `contracts/verifier/src/lib.rs` | 161 / 135 (about 108 excluding embedded VK and test-vector byte tables) | 18,090 | 2: `vk_fingerprint`, `verify_proof` | BN254 host functions (`env.crypto().bn254()`) | None held. Soundness of every claim depends on it | `CCUF6M5Y6B6VR5HB72M7VFBHLC7ILBBKAGF6TI76PZ5YUOI6Q72HXTIE` |
| Circuit | `circuits/chest.circom` | 42 lines total (`wc -l`) | n/a (r1cs in `circuits/build/chest.r1cs`) | Public inputs: `chestId`, `recipient`; outputs `fingerprint`, `nullifier`; private: `answer`, `salt`, `playerSecret` | circomlib Poseidon | Soundness/zero-knowledge of all chests | n/a |
| Legacy registry (many chests by id) | `contracts/chest/src/lib.rs` | 261 / 223 | 7,905 | `init`, `create_chest`, `claim`, `close_chest`, `get_chest` | verifier via `invoke_contract`; token transfers | Existing legacy chests, still readable and live on testnet | `CCOIK76OU7VHRK5PCE3RKQUDO6C6I7YMBHM3G24FVMZJ2I2ZESBGPHYZ` |

Recommended scope for the audit request: factory, chest-one, verifier, and the circuit (the verifier is only as good as the circuit and setup behind it; ROADMAP.md already plans "external audit of the circuit and verifier"). Total Rust under audit: about 615 non-comment lines (factory 240 + chest-one 238 + verifier 135), about 768 lines total.

Out of scope or optional (`TODO` decide with the auditor):
- Legacy registry `contracts/chest`: still deployed and linked from the README, but superseded by the factory design. Include only if it will be live on mainnet; otherwise declare it deprecated and not deployed to mainnet.
- `contracts/normal-chest`: deliberate insecure baseline for the attack demo (answer in clear). Not for mainnet; exclude explicitly.
- Off-chain: relayer (`relayer/`, app API routes), SDK, passkey wallet (smart-wallet `__check_auth` is outside Kuyfi coverage and belongs to the passkey-kit stack, not this repo).

Toolchain: `soroban-sdk = "27.0.6"`, edition 2024, release profile with `overflow-checks = true`, `opt-level = "z"`, `lto`, `panic = "abort"`.

---

## 4. Architecture

- **One contract per chest.** `ChestFactory.create_chest(creator, question, fingerprint, prizes, duration_days)` requires `creator.require_auth()`, validates (1-50 places, every prize > 0, sum without overflow, duration 1..`max_duration_days`, question <= 280 bytes), computes the prepaid reserve, deploys a `ChestOne` with `deploy_v2` (salt = chest counter), then moves tokens creator to treasury (creation fee) and creator to chest (prizes + reserve). The factory never holds funds. It keeps a `ChestAt(i)` listing in persistent storage with a TTL proportional to the chest duration.
- **Fee model (prepaid reserve).** `fee_reserve = sum(prizes) * daily_fee_bps * days / 10000`, paid up front. Daily fees (simple, on the initial prize) are taken lazily only from the reserve, by `claim`, `close` or the public `accrue_fees`, and sent to the treasury. A failing treasury transfer is skipped (`try_transfer`), so it cannot block claim or close. Intended invariant: token balance == `prize_pool` + `fee_reserve`. `daily_fee_bps` is capped at 100 (1%/day) in the factory; testnet config is 10 bps, 5 XLM creation fee, max 30 days.
- **Claim.** `claim(recipient, nullifier, proof)`: rejects closed, expired, sold-out and used-nullifier cases, accrues fees, then calls the verifier with public inputs in circuit order `[fingerprint, nullifier, chestId, recipient]`. `chestId` = field of this contract's address and `recipient` = field of the recipient address, both computed as `sha256(xdr(Address))` with byte 0 zeroed (so the value is below the BN254 scalar modulus). A verifier trap or `false` returns `InvalidProof`. On success the nullifier is stored, place `k` pays exactly `prizes[k]`, and the token transfer goes to `recipient`. The recipient does not sign (authorization is knowledge of the answer; the relayer or any fee payer can submit).
- **Close.** Creator any time before expiry; anyone after expiry (refund still goes to the creator). Refunds unclaimed prize + remaining reserve. Factory `close` forwards and has the creator sign at the root.
- **Admin surface (factory only).** `set_fees`, `set_treasury`, `set_chest_wasm` (affects only new chests), two-step admin handover (`propose_admin` / `accept_admin`). No upgrade path for existing chests. Admin is a single G account today (`TODO` move to multisig before mainnet).
- **Init safety.** `ChestOne.__constructor` runs only in the factory's deploy transaction; there is no callable `init`.

---

## 5. Threat model (STRIDE, first pass for the readiness review)

`TODO` the rules require a STRIDE threat model with the application; this is a draft to be reviewed by the team, not a finished artifact.

| Threat | Asset / path | Mitigation in code | Residual risk / audit question |
|---|---|---|---|
| Spoofing | Recipient or creator impersonation | `creator.require_auth()` on create/close; recipient is a public input of the proof; admin functions gated by `cfg.admin.require_auth()` | `claim` takes no recipient signature by design. Confirm no path pays anyone other than `recipient` |
| Tampering | Proof or recipient altered by relayer/observer | Proof bound to recipient field and chest field; verifier checks public inputs are canonical field elements (`NonCanonicalPublicInput`) and input count | Soundness depends on the circuit constraints (see circuit note below) and the trusted setup |
| Repudiation | Disputes about who claimed | Events `claimed`, `closed`, `fee_daily`, `fee_creation`, `chest_created`, `rejected` | None identified |
| Information disclosure | Answer from the on-chain fingerprint | Only `Poseidon(answer, salt)` stored | Salt is derived from the public question (`sha256(question)`), so the answer is the only secret: low-entropy answers can be brute-forced offline and the prize taken. Mitigation is guidance (use phrases), not enforced |
| Denial of service | Block claims/close; storage exhaustion | Treasury failure is skipped; claim count bounded (<= 50 places); question <= 280 bytes; `list_chests` limit capped at 50 | Instance and nullifier TTL: no `extend_ttl` in chest-one on purpose (it also extends the shared wasm entry). Chest relies on the network default persistent TTL (120 days on mainnet per the contract comments) to cover 30-day chests. Audit question: archival behavior of the instance and `Nullifier` entries after a long idle period |
| Elevation of privilege | Admin takes funds | Factory never holds funds; admin cannot touch existing chests; fee cap 1%/day; `set_chest_wasm` affects new chests only | Admin can point new chests at a malicious wasm or change the treasury. Needs multisig and ideally a timelock (`TODO`) |

Specific properties we ask the auditor to test:
1. Balance invariant `balance == prize_pool + fee_reserve` across claim/close/accrue, including the failed-treasury path.
2. Proof binding: a proof for chest A, recipient X must not verify for chest B or recipient Y.
3. Nullifier = `Poseidon(playerSecret, chestId)`, stored persistently per chest. A nullifier-reuse attack and a TTL/archival replay attack.
4. `field_from_address` collisions (sha256 truncated to 248 bits) and canonicality of public inputs.
5. Integer handling: `i128` arithmetic in `accrue` (`prize_initial * bps * days`) and the reserve computation in the factory (uses `checked_mul`); `prize += p` in the chest constructor is unchecked but built with `overflow-checks = true` and prizes are pre-validated by the factory.
6. Re-entrancy through the token contract (`transfer` before event, state saved before transfer in `claim`; in `close` state is saved after the refund transfer: `TODO` ask the auditor to review ordering, the SAC is trusted today but the token is configurable in the factory).

### Known limitations (stated, not hidden)

- **No Sybil resistance.** The circuit does not bind `playerSecret` to the recipient. The nullifier only stops replay of one proof. One person who knows the answer can take several places with different secrets and recipients. Bounded by the number of places in a chest; proof of personhood is future work. (README, SDK README.)
- **Answer entropy.** See Information disclosure above.
- **Circuit constraint.** `recipient` enters only through `recipientSq <== recipient * recipient` (a dummy constraint so it is not optimized away; the on-chain public-input binding is what enforces it). `TODO` ask the auditor to confirm this is sufficient for Groth16 public-input binding and that no under-constrained signal exists (`answer`, `salt` and `playerSecret` are unconstrained field elements; the fingerprint equals whatever Poseidon yields).
- **Trusted setup.** The current verification key comes from `circuits/scripts/setup.sh`: a single-party Powers of Tau (bn128, 2^12) plus a single phase-2 contribution, entropy from `/dev/urandom`. Anyone who knows that toxic waste can forge proofs. A multi-party ceremony is in progress on the `ceremony` worktree (`/Users/paukoh/Chest ZK-ceremony`, branch `ceremony`); at commit `3dd6b63` it contains no ceremony artifacts or transcript. `TODO` the verifier VK must be regenerated and redeployed after the ceremony, and the audit must be run on the final VK. Do not freeze code before this.
- **Kuyfi scans are not an audit.** Kuyfi v0.1.0 is a black-box testnet scanner (https://github.com/alex0tico/kuyfi). Results in `security/README.md` (scan log): chest registry 0 findings (48 vectors), verifier 0 findings (9 vectors), factory v3 `CCEUDLQ2...CLUZ` 0 findings (11 functions, 92 vectors, 16 testnet tx), v3 throwaway chest 0 findings (44 vectors, 0 testnet tx broadcast: every vector stopped at simulation). The one earlier HIGH (KYF-001, `recipient_field` entrypoint with an unauthenticated `Address`) was fixed and closed in the table. Important: on the throwaway chest Kuyfi never reached the claim/payout success paths. Note the factory scanned (`CCEUDLQ2...`) is a different deployment from the current one in `deployments/factory-testnet.json` (`CBKH5Z25...`); `TODO` re-scan or record the wasm-hash equivalence before citing this as covering the audited code. Kuyfi covers neither the circuit, the cryptography, nor passkey `__check_auth`.
- **Not a full audit of off-chain code.** Relayer and app are out of the proposed scope.

---

## 6. Test coverage

Counts are `#[test]` / test-function declarations, not execution results. `TODO` run `cargo test` in each contract on a clean checkout and paste the actual pass counts here before sending (this document did not build or run tests).

| Suite | Location | Tests (counted) | Notes |
|---|---|---|---|
| Factory + chest-one | `contracts/factory/src/test.rs` | 31 | Deploys the real chest-one wasm via `contractimport!` from `../chest-one/target/wasm32v1-none/release/chestzk_chest_one.wasm` (needs a prior release build of chest-one). Covers funding and fees, creator auth, valid claim, copied proof with another recipient, proof for another nullifier or chest, verifier trap, nullifier reuse, sold out, close/refund, expiry, fee accrual never above reserve, failing treasury, constructor not callable outside the factory, duration/amount bounds, fee cap, admin-only setters, two-step handover, podium schedules, 50 places |
| Verifier | `contracts/verifier/src/lib.rs` (inline) | 3 | Wrong public-input count, canonical-input boundaries, embedded real proof verifies |
| Legacy registry | `contracts/chest/src/test.rs` | 9 | Mock verifier |
| Normal chest (out of scope) | `contracts/normal-chest/src/test.rs` | 9 | Demo baseline |
| chest-one | none directly | 0 | Covered only through the factory suite |
| SDK | `packages/sdk/test/normalize.test.ts` | 10 | Answer normalization only; `npm run e2e` (podium on testnet) is a script, not a CI test |
| Fuzz | `.fuzz/` | `TODO` | Present in the repo root; not inspected for this document |

Gaps to close before the audit (honest list): no property/fuzz tests for the fee/balance invariant, no test of the TTL/archival scenarios, no test with a real (non-mock) verifier at the chest-one level beyond the factory suite, SDK tests cover normalization only.

### CI

`.github/workflows/ci.yml` runs on push to main/master and on PRs, with two jobs: `app` (pnpm install + build) and `contracts` (`cargo test` in `contracts/chest` only, i.e. the legacy registry). **The factory, chest-one and verifier are not in CI**, and the factory tests need a prior chest-one wasm build. `TODO` add jobs for `contracts/chest-one` (build wasm), `contracts/factory`, `contracts/verifier`, `cargo clippy`, `cargo audit`, and the SDK tests. CI status of the integrate branch: `TODO` (not checked; no run history inspected).

---

## 7. Deployment plan (mainnet, beta with caps)

Direction from ROADMAP.md ("Mainnet beta con tope de premio por cofre", target end of January 2027). Details below are the plan to confirm, not current facts.

1. Pre-requisites: multi-party ceremony finished, VK regenerated, verifier redeployed; code freeze commit tagged; internal security review done.
2. Beta caps (`TODO` choose numbers): per-chest prize cap and total value cap during the beta. Today `create_chest` has no prize cap in the contract (only places <= 50, duration <= `max_duration_days`). Options: enforce a cap in the factory (changes audited code, so decide before freeze) or enforce in the app/SDK only (weaker: anyone can call the contract directly).
3. Deploy script: `scripts/` (setup script exists for the factory on testnet; `TODO` a mainnet deploy script that uploads wasm, deploys verifier + factory with constructor args, records hashes in `deployments/`, and verifies the wasm hash against the audited build).
4. Reproducible build: `TODO` document toolchain versions and a deterministic build command, and publish the wasm hashes in the audit report appendix.
5. Admin key: replace the single G admin with a multisig; `TODO` decide timelock for `set_chest_wasm` / `set_treasury`.
6. Monitoring: events (`chest_created`, `claimed`, `rejected`, `fee_daily`) feed the app; `TODO` alerting for rejected-proof spikes and balance-invariant checks.
7. Timing risk: the audit cannot finish before the beta under the program's own timelines (section 1). Options for the team: launch the beta with strict caps and a clear "unaudited" label, or delay mainnet until the audit finishes. This is the team's decision; the Audit Bank readiness review explicitly expects the project to be close to mainnet.

---

## 8. Readiness checklist

Built from the requirements quoted in section 1 (the official Audit Readiness Checklist items could not be read; `TODO` reconcile).

| Requirement | Status | Evidence / action |
|---|---|---|
| SCF-funded project | NOT MET | See section 1. Blocking |
| Pass KYC and sanctions checks | `TODO` | Identify the responsible legal person |
| No other commercial SDF grant | `TODO` | Confirm |
| Priority category or traction criteria | `TODO` | Pitch Loot as a prize-escrow/airdrop primitive; SDF decides |
| Code complete for the audit scope | PARTIAL | Contracts exist on `integrate-factory`; branch not merged to `main`; verifier VK will change after the ceremony |
| Code freeze commit hash | NOT FROZEN | Current candidate: `3dd6b634bb4f34c50939b7acfb20a3c14e809a20` (branch `integrate-factory`). `TODO` merge, tag, record |
| Extensive tests | PARTIAL | 31 + 3 tests on in-scope contracts (counted, not run here); gaps listed in section 6 |
| Deployed on testnet | MET | Factory, verifier and chest instances at the addresses in section 3 |
| Self-service tooling results with a fix plan | PARTIAL | Kuyfi: 0 findings on registry, verifier and factory v3 (scan log in `security/README.md`; `audits/` raw reports). `TODO` add a Rust static pass (clippy, `cargo audit`, and one of the Soroban tools listed at https://developers.stellar.org/docs/tools/developer-tools/security-tools) and write the vulnerability list + fix plan, even if empty |
| STRIDE threat model | DRAFT | Section 5; `TODO` team review |
| Documentation | PARTIAL | README, `security/README.md`, SDK README, DESIGN.md, ROADMAP.md exist. `TODO` a single architecture document with the state machine, storage layout and TTL rationale, plus NatSpec-style comments on every public function |
| Deployment scripts | PARTIAL | Testnet setup script exists; mainnet script `TODO` |
| Trusted setup | NOT MET | Single-party today; ceremony in progress (section 5) |
| CI | PARTIAL | Only the legacy contract and app build run (section 6) |
| Responsive security contact and co-pay budget | `TODO` | Names in section 2; budget at least the 5% co-pay |
| Reproducible build + published wasm hashes | `TODO` | Section 7 |

---

## 9. Suggested sequence

1. Now: ask for the SCF referral, submit the Build Award interest, finish the ceremony, merge and tag the factory branch.
2. Before submitting the SCF application: put this package's sections 2, 5 and 6 into the SCF abstract as evidence of security maturity.
3. After the award and the testnet tranche: freeze code, fill every `TODO` above, then send the Audit Bank intake form from the invitation email, attaching this document.
4. If mainnet beta must happen earlier: say so in the SCF application, keep caps low, and label it unaudited. Do not describe Kuyfi scans as an audit anywhere (UI, pitch, README).

## Sources

- https://stellar.org/grants-and-funding/soroban-audit-bank
- https://stellar.org/blog/developers/soroban-security-audit-bank-raising-the-standard-for-smart-contract-security
- https://stellar.gitbook.io/scf-handbook/supporting-programs/audit-bank/official-rules
- https://stellar.gitbook.io/scf-handbook/supporting-programs/audit-bank
- https://stellar.org/blog/ecosystem/introducing-scf-v7
- https://communityfund.stellar.org/awards (round dates, e.g. SCF #39: https://communityfund.stellar.org/awards/rec9bKSlg8jOYiwS0)
- https://developers.stellar.org/docs/build/security-docs and https://developers.stellar.org/docs/tools/developer-tools/security-tools (linked from the program page; not fetched)
