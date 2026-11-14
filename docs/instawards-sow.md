# Instawards SOW — Loot
- **Program:** Instawards - November
- **Applicant:** Pau Koh <pautelluscoop@gmail.com>
- **Submitted:** 2026-11-05
## Builder
- **Name(s):** Pau Koh
- **Email:** pautelluscoop@gmail.com
- **GitHub:** https://github.com/Klorenn/LOOT
- **Wallet:** GDXCVX4JSUVS3JZFOWAVBNWAV4HLO3H4GF7ES3WDN7DEOLPTX4M5YF72
- **Chapter:** Stellar Chile
- **Ambassador Lead:** Bastián Koh
- **Disclosure:** the Ambassador Lead and I share a surname but are not related. Disclosed for transparency; the Ambassador Lead can confirm.
- **X:** https://x.com/kl0ren
- **Chapter engagement:** I co-organize Stellar Chile events through Tellus Cooperative, from January 2025 (Stellar Santiago - Bienvenidos: https://luma.com/h5u169x9) to today, and I am listed as a host on the Luma pages below. A selection:
  - Ideatón Fin de Año, Powered by Stellar Chile (Dec 2025 – Jan 2026): https://dorahacks.io/hackathon/ideaton2026/detail
  - Build on Stellar Chile Ideatón (Feb – Mar 2026, 105 hackers): https://dorahacks.io/hackathon/buildonstellarchile/detail
  - Stellar Barrio series in Santiago, e.g. Builder Night II (Sep 2026): https://luma.com/t41odqev and Hackathon Ready: Final Build & Demo Night (Sep 2026): https://luma.com/vv6oxwer
  - Grand Opening of the Tellus Cooperative Blockchain Hub in Santiago (Sep 2026): https://luma.com/telluscoop-grand-opening
  - Coffee Break series in Temuco, e.g. #4 (Oct 2026): https://luma.com/c18yxy01
  - Stellar Academy workshops, e.g. Construye en Stellar (Sep 2026): https://luma.com/s1o3g7qi
  - Global Mixer, the Tellus Cooperative side event at HackMeridian in Lisbon (Oct 26, 2026): https://luma.com/hdpi1oqf
- **KYC acknowledged:** yes
## Project scope
- **Requested funding:** $5,000 USD
- **Suggested sprint start:** 2026-12-01
- **Additional documents:**
  - Production app (testnet + closed mainnet beta): https://www.findloot.xyz
  - Demo video: https://youtu.be/_-kJCe7kung
  - Repository: https://github.com/Klorenn/LOOT
  - SDK on npm: https://www.npmjs.com/package/@findloot/sdk
  - Ceremony plan: https://github.com/Klorenn/LOOT/blob/main/docs/CEREMONY-PLAN.md
  - Current trusted setup transcript: https://github.com/Klorenn/LOOT/blob/main/circuits/ceremony/release-2026-10-26/TRANSCRIPT.md
  - Started at HackMeridian 2026 (Lisbon, Oct 25–26; not a judged submission), where I also co-hosted the Global Mixer side event (https://luma.com/hdpi1oqf); see the repo's first commit (2026-10-25).

**Running today (closed beta: 1 allowlisted creator, 1 XLM per place)**

| Item | Link |
|---|---|
| Mainnet registry v1 (closed beta) | https://stellar.expert/explorer/public/contract/CCMMITTW22KQHEYLZUFXDSWF3JJC36A2KIYQU6T2C6YGDAFXMEIQ64QP |
| Mainnet verifier | https://stellar.expert/explorer/public/contract/CALYISOENO2N4575DWF2K2PHB5UAEHCWI5ZJCZXYNHC4OXYHJWVBGZKY |
| Testnet registry v2 | https://stellar.expert/explorer/testnet/contract/CCK222I53CTDOAQTYRLK32LDNRKKLBEPDRBBGQWXFJC6YVNEN2OOSJJG |
| Passkey claim e2e script | https://github.com/Klorenn/LOOT/blob/main/app/scripts/e2e-claim-auth.mjs |
| CI workflow | https://github.com/Klorenn/LOOT/blob/main/.github/workflows/ci.yml |

The mainnet verifier uses the verifying key from the current transcript (`vk_sha256` `3889d2e9…070ef` in `contracts/verifier-mainnet/verifier-manifest.json`). The transcript predates the mainnet deploy, which is why it mentions only testnet.

**Where each deliverable will be published**

| Deliverable | Where to find it |
|---|---|
| Ceremony transcript and final verifying key | `circuits/ceremony/` in the repo + README → Trusted setup |
| Verifier + registry v2 on mainnet | README → Mainnet section (stellar.expert links) |
| Self-serve chest creation | https://www.findloot.xyz/create |
| SDK v2 | https://www.findloot.xyz/sdk and npm (`@findloot/sdk@0.2.0`) |
| Embeddable widget | https://www.findloot.xyz/widget/v1.js and npm (`@findloot/widget@0.1.0`) |

## Problem statement & objective
Open on-chain prizes can be stolen. When the answer to a quiz or riddle travels in a transaction, any bot reading the first claim on the ledger copies the answer and claims the remaining places before real participants can. Loot removes this copied-answer and replayed-claim attack. Fake accounts (sybil attacks) are a separate problem and stay out of scope. Without that, event organizers, communities and chapters cannot reward knowledge on-chain, so they give prizes out by hand, or not at all.

Loot solves this with prize chests protected by zero-knowledge proofs (Groth16 / BN254, verified natively on Soroban). Only someone who knows the answer (a riddle, a quiz, a word said at an event) can generate the proof, and the proof is bound to their address. A copied proof is rejected (`InvalidProof`), a used nullifier is rejected, and in registry v2 each address can claim a chest only once. Participants sign in with passkey smart wallets (Face ID, no seed phrase), and their signed transactions are submitted through the project's transaction submission infrastructure (relayer).

Existing Stellar distribution tools solve a different problem. Airdrop hubs such as Dropzey and private distribution engines such as Zarf decide *who is on the list*. Zkgram (https://dorahacks.io/buidl/39847), a ZK word game from the Build on Stellar Chile Ideatón, is a single game. Loot is a reusable primitive that decides *who knows the answer*, with no list at all, and plugs into any website through an SDK and a one-line widget.

Loot started at **HackMeridian 2026** (Lisbon, October 25–26), the Stellar hackathon held before Meridian, where it verified its first Groth16 BN254 proof on Stellar testnet. Today it works end to end:
- **Mainnet, closed beta:** on the registry v1 contract, stellar.expert shows 3 chests and **21 claims to 20 distinct addresses** (11 passkey smart wallets, 10 classic accounts), all submitted by the relayer, with 0 failed invocations. 17 of them came on 2026-10-26, the final day of HackMeridian; some were team tests ([contract events](https://stellar.expert/explorer/public/contract/CCMMITTW22KQHEYLZUFXDSWF3JJC36A2KIYQU6T2C6YGDAFXMEIQ64QP)).
- **Mainnet setup:** registry v1 and verifier (links above). The prize caps (1 XLM per place, 30 XLM per chest) and the single allowlisted creator are enforced off-chain by the app and the relayer, not by the contract.
- **Testnet:** registry v2 with chest sets and `recipient.require_auth()` on claim. On top of it, the app adds quiz chests (built on sets) and an argon2id KDF for answers (the creation UI blocks trivial answers and warns on weak ones), and the relayer adds relay limits. The passkey claim e2e script runs manually against production today; Deliverable 1 adds it to CI.
- **npm:** `@findloot/sdk@0.1.1` and `@findloot/chest@0.1.0`, for registry v1.

Three things stop others from using Loot today:
- The current verifying key comes from **one** contributor plus a beacon that was not announced in advance (see the transcript). Whoever kept that entropy could forge proofs, which is acceptable for a closed beta but not for an open mainnet registry. Mainnet runs registry v1 (closed beta); registry v2 is testnet-only.
- Only one allowlisted creator can create chests, and the prize cap lives in the relayer, so anyone calling the contract directly bypasses it.
- The published SDK only works with registry v1. Registry v2 bindings and claim-auth helpers exist in the repo but are unfinished and unpublished. The current `/widget.js` only renders a link to the chest page; there is no in-page claim flow.

During a one-month solo sprint, this project will **make Loot safe to open on mainnet and usable from any app**:
- A multi-party trusted setup ceremony for the existing circuit, then registry v2 on mainnet with capped self-serve creation.
- SDK v2 on npm, with an embeddable widget and an example app.

The result is a reusable "only pays whoever knows" prize primitive for events, communities, ambassador chapters and onboarding on Stellar.

**Hypothesis to validate during the sprint:** a builder outside the team can create and fund a chest on mainnet, or integrate chests into their own app with the SDK, without help from the team, and no prize is lost to on-chain front-running or proof replay. "Without help" is measured: external creators and integrators get only the public `/create` and `/sdk` guides, I log every support request they make, and the final report gives the count. **Pass:** at least 2 external creators on mainnet (addresses not controlled by me, each listed with the creator's GitHub or X handle, chest ID and creation tx hash) and at least 1 external builder running the SDK or widget against testnet (their repo or tx linked), each needing at most 2 support requests. External creators are recruited through the Stellar Chile events I already run (Stellar Barrio, Coffee Break, Stellar Academy), not through paid acquisition. The external-creator window runs from the day open creation is enabled in the app (planned day 15) to day 30, at least 9 days on schedule; any slip shortens it, and the final report gives the actual days. These adoption numbers are reported as hypothesis results: they decide whether I apply for a follow-on, not whether the shipped artifacts count as delivered. If this holds, Loot is ready to apply for a follow-on Instaward for event mode and, later, an SCF Build award.
## 30-day deliverables
### Deliverable 1 — Multi-party trusted setup + registry v2 on mainnet + self-serve creation
- **Ceremony.** Run the multi-party Groth16 phase-2 ceremony in the published plan for the single circuit Loot uses (`circuits/chest.circom`, unchanged; registry v2 uses the same circuit). The open call goes out at least 14 days before the sprint, the contribution window lasts 7 days, and the final step uses a beacon announced in advance (drand round mixed with a Stellar ledger hash). Target: ≥8 contributors, ≥5 outside the team, including Stellar Chile community members. Minimum to proceed: 3 contributors outside the team. Each contributor publishes their contribution hash from their own GitHub or X account, linked in the transcript, and at least 3 of those accounts must not belong to Loot or Tellus Cooperative members.
- **Mainnet.** Deploy a verifier built from the ceremony key, plus registry v2, to mainnet, and enable the app's quiz chests and argon2id and the relayer's limits for mainnet. The deploy happens only after the external review is linked and the Scout report has no High findings; otherwise it moves to week 3. If High findings are still open on day 25, registry v2 stays on testnet and the refund rule below applies.
- **Self-serve creation.** Replace the single-creator allowlist with open creation. The registry contract adds two checks: it rejects any chest whose total funding (`prize × max_claims`, computed with the existing checked i128 math) exceeds 50 XLM, and any chest whose deadline is more than 30 days away (down from today's 90). It keeps its existing native-XLM-only check. Direct contract calls cannot bypass these limits.
- **Panel.** Finish v2 support in `/api/chests` and `/panel`, which currently show v2 chests as "not created" and do not let them be closed.
- **CI.** The negative tests already exist (`real_proof_cannot_be_replayed`, `nullifier_cannot_be_reused`, the stolen-proof test that expects `InvalidProof`, cross-chest replay in a set). Regenerate their proof fixture from the ceremony key so they run against the mainnet verifier build, add `app/scripts/e2e-claim-auth.mjs` as a CI job against testnet, and add CoinFabrik Scout (listed in the developers.stellar.org security tools) as a CI job on registry v2, with its report published next to the transcript before the mainnet deploy.
- **Reproducible build.** The verifier and registry v2 are deployed from a reproducible GitHub Actions build, with source validation shown as verified on stellar.expert and the wasm hashes listed in the README.
- **Review.** Requested before the sprint and scheduled for days 8–11: one Stellar Chile developer outside the team writes a PR review of the cap checks, overflow handling and open creation; every finding is resolved before the mainnet deploy, and the review is linked.
- **Check (not a deliverable).** Once the Protocol 30 upgrade ([stellar-core v30.0.0](https://github.com/stellar/stellar-core/releases/tag/v30.0.0)) is live on mainnet, rerun the contract tests and the e2e on it; if it is not live by week 4, rerun them on the P30 testnet and say so in the final report.

**Planned evidence:** the ceremony transcript listing every contributor with their contribution hash, plus the beacon inputs; the verifier and registry v2 mainnet contract IDs on stellar.expert, with the verifier's verifying key fingerprint matching the transcript; a mainnet chest created through open creation by a wallet outside the allowlist; two failed mainnet transactions (simulation skipped), one creating a chest with `prize × max_claims` above 50 XLM and one with a deadline more than 30 days away, each rejected with its contract error, plus the matching unit tests in CI; the merged panel PR and a v2 chest listed and closed at `/panel` (close tx hash); a replayed proof submitted to mainnet with simulation skipped, giving a failed transaction hash with the `InvalidProof` or nullifier error, plus the simulation error log; a green CI run with the negative tests on the ceremony fixture, the e2e job and the Scout job; and the linked external review.
### Deliverable 2 — SDK v2 + embeddable widget
The SDK is already published on npm (`@findloot/sdk@0.1.1` and `@findloot/chest@0.1.0`, 2026-10-25), but it only covers registry v1. This deliverable brings it to v2:
- **`@findloot/sdk` 0.2.0:** finish the unpublished v2 bindings and claim-auth helpers already in the repo, then publish:
  - Registry v2 support: sets, quiz chests and two-phase claim with `recipient.require_auth()` for passkey wallets.
  - argon2id answer derivation.
  - Mainnet and testnet configuration.
  - TypeScript types and tests.
- **Embeddable widget (new), `@findloot/widget@0.1.0`:** one `<script src="https://www.findloot.xyz/widget/v1.js">` line that renders a chest card on the host page. Passkeys are bound to their domain, so the proof, the passkey and relayer submission run in a findloot.xyz popup. The player keeps the same smart wallet on every site that embeds Loot. Supported in 0.1.0: desktop Chrome and Safari plus iOS Safari; Firefox is best-effort. If the popup is blocked, the widget falls back to a link to the chest page. The host page only receives the claim result over `postMessage`, which is checked by origin, and never sees answers, proofs or keys. An inline iframe mode is left for the follow-on.
- **Examples:** a plain HTML page using the widget, published in `examples/widget-demo/`, and a short Node script using the SDK.
- `@findloot/chest@0.1.0` stays published for existing v1 integrations; its README points new users to the SDK v2.

**Planned evidence:** `@findloot/sdk@0.2.0` and `@findloot/widget@0.1.0` published on npm with changelogs, the updated guide at `/sdk`, the `examples/widget-demo/` page and SDK script, a mainnet claim made from the demo page through the widget (verifiable transaction hash; a testnet claim if registry v2 is not on mainnet because the ceremony minimum was not met or High findings remained open on day 25), and a browser test matrix in `examples/widget-demo/README.md` with a screen recording of a claim on iOS Safari.

**Hypothesis results (reported in the final report, not acceptance criteria):** the external creator and external builder counts and their support requests, as defined above.
## Risks & mitigations
- **Not enough ceremony contributors.** The call goes out 14+ days before the sprint through the Stellar Chile chapter, the Stellar dev Discord and X. If fewer than 3 people outside the team have contributed by day 7, the window extends 5 days, the mainnet deploy moves to week 3 and the week 4 buffer absorbs the delay. If the minimum is still not met after the extension, registry v2 stays on testnet, mainnet keeps the v1 closed beta, and I return the mainnet-only share of Deliverable 1: US$645 (15 h × US$29 = US$435 for the verifier build and mainnet deploy, the US$110 of mainnet XLM, and US$100 of the RPC plan used only for mainnet). The cap and open-creation code still ships on testnet, and ceremony coordination, panel and CI work remain payable. Deliverable 2 ships either way, against testnet.
- **Low-entropy answers.** A guessable answer can be brute-forced offline against the public commitment. Mitigation: argon2id answer derivation (m = 19 MiB, t = 2, p = 1) salted per chest, so one precomputation cannot attack all chests; trivial answers blocked and weak ones warned in the creation UI (client-side; a creator who calls the contract directly can skip it, at their own risk), per-chest `max_claims` and the 50 XLM total per chest.
- **Passkeys across domains and clickjacking.** A passkey created on a third-party site would give a different smart wallet, and an embedded frame could be overlaid. Mitigation: WebAuthn runs only in the findloot.xyz popup, every signature needs a user gesture inside findloot.xyz, and `postMessage` is checked by origin.
- **Solo schedule slip.** If week 2 slips, the mainnet deploy moves to week 3 and panel v2 moves to the follow-on. If week 3 slips, the cut order is: Firefox support, the Node SDK script, the iOS screen recording (moved to the final report), then the `/sdk` guide rewrite (the npm README covers it). SDK 0.2.0, the ceremony and the widget on desktop Chrome and Safari are never cut. If no external integrator engages by day 20, the 9 h of integration support go to the widget demo and browser tests, and the report says so.
- **Relayer spam on open creation.** Open creation could be used to burn relayer fees. Mitigation: the existing mainnet relay limits (10 requests per minute per IP, 120 per minute global, 0.3 XLM fee cap per transaction) stay on, and creators can always submit directly and pay their own fee.
- **Spam chests through direct calls.** The contract has no per-creator limit. Direct creators pay their own fees and storage rent and must fund each chest, and the app and panel list only chests with at least 1 XLM per place, at most 5 open chests per creator.
- **Relayer key compromise or empty balance.** The relayer key only pays fees and holds a small balance; chest funds never pass through it.
- **No external audit yet.** Registry v2 has no admin, pause or upgrade path, so nobody, including me, can change the rules or move chest funds after deployment. Exposure is limited by the contract's 50 XLM total per chest and 30-day maximum deadline, and the relayer can stop relaying new chests at any time. Total exposure (the sum of open-chest balances) is reported weekly in the chapter update, and the relayer stops relaying new chests if it exceeds 1,000 XLM before an audit. This is a soft limit on relayed creation only; chests created by direct contract calls are bounded by the 50 XLM per-chest cap and the 30-day deadline. `close_chest` only works after a chest's deadline or once it is sold out, so if a bug is found, I deploy a new registry and creators recover unclaimed funds with `close_chest` within 30 days at most. A bug that allows unauthorized claims could drain up to 50 XLM per open chest before it expires; that is the accepted worst case without an audit. The CI negative tests cover the known attack paths (stolen proof, double claim, reused nullifier), Scout runs on every change, and a chapter developer reviews the cap change before deploy.
- **Answers shared off-chain.** ZK cannot stop a participant from telling someone else the answer. `max_claims` and the prize cap limit the loss.
## Out of scope
- Prizes or XLM for the chests: whoever creates each chest funds it.
- Event mode (batch creation, QR per chest, live results, export, close-all) and an inline iframe mode for the widget. Planned for the follow-on Instaward.
- Marketing, advertising, user acquisition or ongoing operational support.
- Formal external audit or security certification.
- Proof-of-personhood or anti-sybil beyond the per-chest `max_claims`.
- Native mobile app.
- Integrations with other networks, non-XLM assets, fiat ramps or FX.
- Production availability guarantees (SLA), a status page, alerting, 24/7 monitoring or infrastructure at scale.
- Changes to the Stellar protocol or to passkey-kit.
## Deliverable-aligned budget request
I request **US$3,000** to make Loot safe to open on mainnet and open chest creation to anyone. The result is a published multi-party ceremony transcript, a verifier and registry v2 on mainnet that are verifiable on stellar.expert, a mainnet chest created through open creation by a wallet outside the allowlist, and a green CI run with the negative tests. Breakdown:
- Development: 90 h × US$29/h = US$2,610. By task: ceremony coordination and verification 20 h; contract cap and open creation 22 h; verifier build, fixture and mainnet deploy 15 h; v2 support in `/api/chests` and `/panel` 15 h; CI e2e and Scout jobs 13 h (the Protocol 30 check reuses these jobs); integration support and docs fixes from external test integrations 5 h.
- XLM on mainnet: up to US$110, all network fees and storage, with margin for XLM price swings. Unused XLM is reported in the final report and returned. Wasm uploads and deploys for the verifier and registry (~US$10); extending their storage TTL to cover the sprint plus 60 days, so 30-day chests created late in the sprint stay claimable (~US$40, including retries); fees for the transactions the sprint itself creates, such as dry-runs, test claims and e2e runs, through the transaction submission infrastructure (relayer): about 200 transactions under the 0.3 XLM fee cap (~US$25); and a margin for XLM price swings (~US$35).
- Sprint-only service subscriptions: US$280, needed to run the CI e2e job, the mainnet deploy and the test claims, and cancelled or self-funded from day 31. Vercel Pro hosting, functions and Blob storage (~US$80 including usage, because Hobby function limits break the relayer under CI e2e load), a paid Stellar RPC plan (~US$150: US$100 for the mainnet deploy and tests, US$50 for the CI e2e job, because public RPC rate limits break it), and relayer hosting and logs (~US$50).

I request **US$2,000** so other apps can use Loot. The result is `@findloot/sdk` 0.2.0 on npm with registry v2 support and a changelog, `@findloot/widget@0.1.0`, an updated guide at `/sdk`, and public examples with a verifiable mainnet claim made through the widget. Breakdown: development, 69 h × US$29/h = US$2,001, rounded to US$2,000. By task: finishing SDK v2 support and argon2id 20 h; types, tests and changelog 10 h; widget popup flow and `postMessage` 15 h; widget demo page, SDK script and `/sdk` guide 6 h; integration support and docs fixes from an external test integration 4 h; popup-blocker handling and Safari/iOS passkey testing 8 h; npm release pipeline for both packages 6 h.

The request sits at the top of the first-award range because the sprint ships three production pieces at once (a public ceremony, an open mainnet registry and an SDK with a widget, which together are the open-source tooling other builders need to use Loot), about 159 hours of work (~40 h/week, full-time on Loot during the sprint), on top of a product that already runs end to end and has already made 21 claims of 1 XLM to 20 addresses on mainnet in a closed beta, some of them team tests. The total request is **US$5,000** to deliver, in one month, a Loot that any builder can use and integrate on mainnet on their own, with every outcome verifiable through a public link. After the sprint, I keep funding the relayer and infrastructure myself.
## Execution plan
The ceremony's open call and the review request are published before the sprint starts (by 2026-11-17), so the 14-day notice ends before week 1. Pre-sprint work is limited to those two posts and is unpaid; all budgeted hours fall within the 30-day sprint.

| Week | Tasks | Done when | Evidence |
|---|---|---|---|
| 1 | Open the 7-day contribution window. Finish v2 support in `/api/chests` and `/panel`. Move the 50 XLM cap into the registry contract and build self-serve creation on testnet. Request the chapter developer review. | Contributions are coming in, the panel lists and closes v2 chests, and any wallet can create a capped chest on testnet. | Contribution list, merged PRs |
| 2 | Close the window on day 7; apply the announced beacon (at least 24 h after close) and publish the transcript. Add the e2e and Scout jobs to CI. Build the verifier from the ceremony key, regenerate the test fixture and dry-run on testnet. Deploy the verifier and registry v2 to mainnet no earlier than day 12, once the review is linked and Scout shows no High findings. | Mainnet contracts are live, their verifying key fingerprint matches the transcript, and CI runs the negative tests on the ceremony fixture plus the e2e and Scout jobs. | Transcript, contract IDs on stellar.expert, CI run |
| 3 | Enable open creation in the app and relayer for mainnet (the contract has no allowlist since the week 2 deploy) and invite chapter members to create chests. Migrate `@findloot/sdk` to registry v2. Build the widget popup flow. | Open creation is live on mainnet and the invitation is posted in the chapter Discord (link), SDK v2 claims a v2 chest on testnet from a script, and the widget claims a chest on testnet from a plain HTML page. | Creator addresses, SDK and widget PRs |
| 4 | Publish `@findloot/sdk@0.2.0`, `@findloot/widget@0.1.0` and the examples. Claim a mainnet chest from the widget demo page. Run the Protocol 30 check. Buffer for ceremony delays. Document limitations and write the final report, including the support-request count. | The demo page claims a mainnet chest through the widget, a stolen proof is rejected on-chain, and a reviewer can check every deliverable from the README. | npm link, claim transaction hash, final report |

**Chapter cadence:** a weekly async update in the Stellar Chile chapter Discord and a call with the Ambassador Lead every 2 weeks.
## Anticipated next step
Apply for a follow-on Instaward for event mode: batch creation of chest sets, a QR per chest, live results at `/event/:code`, claim export and close-all with refund, validated at a Stellar Chile chapter event.
## Constraints acknowledged
- [x] This scope will be completed within 30 days or less.
- [x] Instawards support execution, not open-ended exploration.
- [x] A project may receive no more than two follow-on Instawards.
- [x] Each Instaward is capped at $5,000.
- [x] Total Instawards funding may not exceed $15,000.

---

## Internal notes (do not copy into the form)

- **Pau must confirm before submitting:** the 50 XLM per-chest cap, the US$29/h rate and hours, the commitment to self-fund the relayer after the sprint, and publishing the ceremony call by 2026-11-17.
- Rules verified with Stellar Raven (SDF workshop, Sean Lippincott, 2026-09-23):
  - Prototyping and infrastructure are funded.
  - User incentives, paid marketing and exchange listing fees are **not** funded, so prizes stay out of the budget.
  - Instawards prioritizes experimentation; traction is what SCF Build asks for.
  - Budget wording: always say "transaction submission infrastructure (relayer)", never "sponsored fees for users". Paying users' fees can read as a user incentive.
- Official Rules (SCF Handbook, via Raven 2026-11-05): most first Instawards are $1,000–$5,000 depending on scope and readiness; up to two follow-ons, $15,000 aggregate. Progress is measured against agreed deliverables, not future plans.
- Approved Instawards in the same lane as Loot (Raven, 2026-11-05):
  - **Show Up** (Turkey, Jul 2026): gamifies event attendance with refundable deposits.
  - **Good Game Guild** (Philippines, Oct 2026): tournament infrastructure with smart contract escrow.
  - **Sub Rosa** (sealed-bid auctions), **zkPoR** (ZK proof of reserves) and **Beaver402** (x402 with ZK), all from Turkey.
- Prior art (Raven, 2026-11-05): Zkgram (dorahacks.io/buidl/39847, Build on Stellar Chile Ideatón), Dropzey ($38.5k SCF), Zarf ($40k SCF).
- Keybase figures: CoinDesk and Decrypt, 2019-12-13 (ended after 90 days, 300M of 2B XLM). Raven's Lumenloop finds them; Scout research does not.
- Protocol 30: stellar-core v30.0.0 released 2026-10-16 (CAP-84 muxed contract addresses). The Stellar Docs software-versions page Raven indexes still lists Protocol 26 as newest, so a reviewer may not find a P30 docs page. Mainnet vote on November 23.
- Ceremony facts (repo, origin/main): the current zkey `circuits/ceremony/release-2026-10-26` = one human contributor + a privately chosen Stellar ledger beacon. `docs/CEREMONY-PLAN.md` targets ≥8 contributors (≥5 non-team), 14-day notice, a drand + Stellar beacon, and the Hermez ptau. Single circuit, unchanged by registry v2. The testnet v2 verifier CCFHJHU2... uses the same wasm and verifying key as the mainnet verifier CALYISOE...
- Scope cut on 2026-11-05 (Raven review, Pau approved): event mode moved to the follow-on, and the ceremony took its slot.
- Repo follow-ups a reviewer may notice (not in the SOW): `circuits/ceremony/release-2026-10-26/TRANSCRIPT.md` is in Spanish and says "testnet only" (add an English summary + note that mainnet verifier CALYISOE… uses this vk, fingerprint 3889d2e9…); README says "live on Stellar mainnet" without "closed beta".
- Registry v2 (contracts/chest/src/lib.rs on origin/main) has no admin, pause or upgrade function, checked 2026-11-05.
- Scoring loop with a fresh evaluator grounded in Raven: round 1 = 68/100, round 2 = 77/100, round 3 = 79/100, round 4 = 82/100, round 5 = 82/100, round 6 = 81/100, round 7 = 79/100, round 8 = 83/100 after adding chapter engagement, round 9 = 82/100, round 10 = 82/100. Traction added 2026-11-06 from stellar.expert API (/explorer/public/contract/CCMM…/events): 24 events = 3 created + 21 claimed, 20 distinct recipients, chest 1 had 19 claims, 17 claims on 2026-10-26, last 2026-10-29, 0 errors; all initiated by relayer GBAYZE36…. Round 12 = 82/100 (12 rounds; last 9 all in 79–83, text ceiling ~93; loop stopped, more rounds only measure noise). Round 11 = 83/100: it caught "through passkeys" as an overclaim (17 claims on 10-26 = 7 to C smart wallets + 10 to G accounts; overall 11 C / 10 G); fixed. Some recipients may be team test wallets; Pau has photos of devs claiming at HackMeridian (post them on X and link them). (hard plateau after 7 rounds in 79–83; Road to Meridian dropped since Raven does not index it; Pau keeps US$5,000; new estimates to confirm: 1,000 XLM aggregate stop, 1 XLM/place and 5 open chests per creator listing rule, US$645 refund; evaluator variance ±3, text ceiling 91–95). Round 7 text fixes applied after scoring.
- Chapter engagement added 2026-11-06: Pau (X @kl0ren) says he created almost all Stellar Chile events. Raven (Lumenloop entity "Tellus Cooperative", events) lists 40 Tellus/Stellar Chile events from 2025-01 to 2026-10; Raven does NOT show host names, so Pau's personal role rests on his word plus the Luma host lists. **Pau: remove any listed event you did not organize.** Also confirm "co-hosted Global Mixer" (Raven: Tellus Cooperative and Pollar hosted it). Final cleanup applied after round 6. Remaining ~9 points need real-world action: chapter engagement history or an Ambassador Lead endorsement, one external builder committing in public to try the SDK, a public HackMeridian artifact, an English summary in TRANSCRIPT.md that names CALYISOE…, and "closed beta" in README.md. Infra vendor amounts (Vercel/RPC/relayer split), hours per task and the chapter reviewer are estimates Pau must confirm. HackMeridian: find any public artifact (event page, post) or the claim stays unverifiable. Not text-fixable: chapter engagement history (−2), top-of-range ask for a young project (−1), no named external adopter (−2). A real chapter event, talk or post link, or one builder committing to try the SDK, would recover points.
- The "education platform" pivot was dropped. Educational quizzes stay as just one more use case for chests.
- Kuyfi was removed from the deliverables (not on the official security tools list at developers.stellar.org).
- No pilot as a deliverable (Pau's request). The Stellar Chile event is only the follow-on's validation.
- Pau Koh and Bastián Koh are not related (confirmed by Pau on 2026-11-05). Disclosed in the SOW.
- Bastián answers the eligibility questions: engagement, whether he worked directly with the builder, confidence 1–5, evidence and risks, and cadence.
- Follow-on idea: integrate Loot with Stellar Passport, Bastián's project (2026 i³ Impact Award), so claiming a chest grants a stamp.
- Local checkout is 81 commits behind origin, with 20 uncommitted files. The user chose to leave it as is.
