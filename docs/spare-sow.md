# Instawards SOW — Spare
- **Program:** Instawards - ⟨TODO: round⟩
- **Applicant:** ⟨TODO: name⟩ <⟨TODO: email⟩>
## Builder
- **Name(s):** ⟨TODO⟩
- **GitHub:** ⟨TODO⟩
- **X:** ⟨TODO⟩
- **Wallet:** ⟨TODO⟩
- **Chapter:** Stellar Chile
- **Chapter engagement:** ⟨TODO: each entry as a link (Luma or DoraHacks page) with the date and my role⟩
- **KYC acknowledged:** yes
## Project scope
- **Requested funding:** $5,000 USD
- **Suggested sprint start:** ⟨TODO⟩
- **Additional documents:**
  - Repository (MIT): ⟨TODO⟩
  - Prior Stellar work: ⟨TODO: each entry as a link (repo, DoraHacks build or stellar.expert contract) with the date and my role⟩
  - Contract reviewer: ⟨TODO: Stellar Chile developer's name and GitHub⟩
  - Quickstart tester: ⟨TODO: a Stellar Chile developer's name and GitHub, not the contract reviewer⟩

**Where each deliverable will be published**

| Deliverable | Where to find it |
|---|---|
| `spare-sdk` (TypeScript) | npm + repo |
| Stellar Wallets Kit wrapper | npm (`spare-wallets-kit`) + repo |
| Foundation registry contract | README → Mainnet section (stellar.expert link, source verified) |
| Indexer + public dashboard | ⟨TODO: domain⟩ |
| Demo app | ⟨TODO: domain⟩/demo |

## Problem statement & objective
In Chile, pharmacies and supermarkets ask "¿Dona su vuelto?" ("would you like to donate your change?") at checkout, and small amounts add up to real money for foundations. I found no Stellar package that lets an existing app add a per-transaction donation at signing time (Stellar Raven Scout and Lumenloop search, 2026-11-09). A user who wants to give a little every time they pay has to open a separate donation platform, find a foundation and send another payment, so the low fees that make micro-donations possible on Stellar mostly go unused for giving.

Spare is an open-source kit that any Stellar app can add in a few lines. Before the user signs, the app shows *"Add US$0.50 for [foundation]?"* or *"Round up to the next dollar?"*. If the user accepts, the donation goes straight to the foundation's Stellar account. Spare never holds funds and takes no cut. The first users are Stellar apps and USDC-holding foundations anywhere; the Chilean checkout habit is the model, not the first market.

**How it works on Stellar:**
- **Classic transactions (payments, path payments, any classic operation):** the SDK appends a `payment` operation to the foundation in the **same transaction**, so the purchase and the donation succeed or fail together, with one signature.
- **Soroban contract calls:** a transaction with `InvokeHostFunction` can hold only that one operation, so the donation cannot be bundled. The SDK sends it as a separate payment right after the main transaction succeeds. That needs a second wallet signature, and the UI says so before the user accepts.
- **Hardware wallets.** Because the donation is its own payment operation, a Ledger connected through Stellar Wallets Kit shows it on the device screen ("Payment 0.50 USDC to …") before the user approves. The user sees exactly what they sign.
- **The user always decides.** Nothing is added without an explicit yes on each transaction, or a setting the user turned on and can turn off. The amount is shown in USDC before signing.

**Foundations register and verify themselves, using a Stellar standard.** A foundation registers its G… account in the Spare registry contract and lists that same account in the `ACCOUNTS` field of its website's `stellar.toml` (SEP-1). Nobody approves it by hand: the SDK, the indexer and the dashboard re-check the `stellar.toml` and only offer domain-verified foundations. "Domain-verified" means this account is listed on this website's `stellar.toml`, nothing more.

**Every Spare-tagged donation is traceable on-chain.** The SDK sets the transaction memo to `spare:<appId>` (the app picks `appId`, at most 22 ASCII bytes so the memo fits Stellar's 28-byte text memo) on every follow-up payment, and on bundled transactions when the memo is free. The indexer attributes a donation to Spare and to the app only from that tag; payments to foundations it cannot tag are shown as "unattributed". The public dashboard shows, per foundation, how much it received through Spare and from which apps, with links to every transaction. It aggregates by app and foundation and does not list donor addresses, though each linked transaction on stellar.expert shows its source account.

**Fit with the Instawards examples:** "open-source tooling used by other builders". `spare-sdk` and the Wallets Kit wrapper are built for other Stellar apps to adopt, with a documented quickstart and a CI-tested example integration; adoption during the sprint is reported as a hypothesis result.

**Why Stellar:** sub-cent fees make a US$0.50 donation worth sending; classic transactions bundle several operations atomically, so the donation rides in the same transaction as the purchase; SEP-1 gives foundations a standard way to prove which account is theirs; and USDC on Stellar reaches foundations in regions with Stellar anchors (for example ClickPesa in Tanzania and HoneyCoin in Kenya) that can cash it out locally. The first target is foundations that already hold or accept USDC on Stellar; Chilean foundations can receive and hold USDC until a CLP route exists.

**Prior art (checked in Stellar Raven's Lumenloop and Scout indexes on 2026-11-09):**
- **EasyGive** (Stellar GIVE Hackathon Argentina 2025; demo at easygive.app, last commit March 2026) adds donations to its own checkout; it ships no SDK or package for other apps.
- **Giveth** ($50,000 from SCF), **TAP4Change** ($80,608, social micro-funding), **Give Credit** ($97,000, Soroban donations), **The Give Hub** ($45,000 from SCF) and **Lumens for Charity** (inactive), plus hackathon builds such as Trace, DONATRACE, Colmena, TrustBid and GiveChain (from our own Build on Stellar Chile Ideatón), are donation platforms: donors go to them. Spare works the other way: the donation comes to the user inside the apps they already use, at signing time.
- **Stellar Donate-Safe** (LATAM Hackathon) uses Stellar Wallets Kit to send donations to NGOs from its own app; Spare packages the donation step so any other app can add it.
- **Glo Dollar (USDGLO)** sends the yield of its reserves to charity; it is a stablecoin, not a per-transaction donation tool.

**Known limitation:** I found no Chilean peso (CLP) anchor in Raven's anchor directory, and I could not confirm whether MoneyGram's global cash-out covers Chile. Spare is global by design: any foundation with a Stellar account and an authorized USDC trustline can register.

**Hypothesis to validate during the sprint:** a developer can add Spare to an existing Stellar app in under 30 minutes using only the quickstart, and a user can accept a donation with one tap on classic transactions. Adoption by outside apps and foundations is reported as a hypothesis result, not an acceptance criterion.
## 30-day deliverables
### Deliverable 1 — `spare-sdk`, Wallets Kit wrapper and demo app
- **`spare-sdk` (TypeScript, npm):** `addDonation(tx, { foundation, amount | roundUp, appId })` appends the payment operation to a classic transaction, raises the fee for the extra operation and sets the `spare:<appId>` memo if the memo is free; `donateAfter(result, …)` sends the tagged follow-up payment for Soroban calls; helpers to list domain-verified foundations and check a `stellar.toml`. Before offering a donation, it checks that the foundation has an authorized USDC trustline, that the user has a USDC trustline, and that the user's USDC balance covers the donation (plus the purchase, when the purchase is also in USDC) and the fee; otherwise no donation is offered. Round-up is offered only when the purchase is in USDC; otherwise only a fixed amount is offered. It only accepts USDC issued by Circle (`GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN`), rejects foundations that are not domain-verified, and enforces a maximum the app sets.
- **Stellar Wallets Kit wrapper (`spare-wallets-kit`):** wraps Wallets Kit's `signTransaction` and inserts the confirmation step ("Add US$0.50 for [foundation]?") before signing, so apps using Wallets Kit (Freighter/Varial, LOBSTR, Ledger and others) can add Spare without building their own UI. Adding an operation changes the transaction's hash and fee, so the wrapper only modifies unsigned, non-fee-bump classic transactions with a single source signer; anything else passes through unchanged and no donation is offered.
- **Demo app:** a small Stellar payment app that uses both, with a classic payment + donation and a Soroban call + follow-up donation.
- **Tests (in CI):** operation building for classic transactions (donation appended, fee, memo, round-up math), rejection of unverified foundations, non-Circle USDC, amounts above the cap, a missing or deauthorized foundation trustline and insufficient balance, pass-through of partly signed, multisig and fee-bump transactions, and the follow-up flow for Soroban calls.

**Planned evidence:**
- Both packages on npm with READMEs and a quickstart.
- The demo app live.
- Two mainnet transactions from the demo app on stellar.expert: one classic payment with the donation in the same transaction, and one Soroban call with its tagged follow-up donation.
- A screen recording of the classic flow signed with a Ledger, showing the donation operation on the device screen, plus testnet transaction hashes signed through the wrapper with Freighter/Varial and LOBSTR.
- A timed screen recording of the named quickstart tester (a developer who did not write Spare) adding Spare to a sample app. Accepted when the tester completes a working testnet donation from the quickstart alone; the elapsed time is reported against the 30-minute hypothesis.
- npm releases published with provenance from GitHub Actions.
- A green CI run.
### Deliverable 2 — Foundation registry, indexer and public dashboard
- **Registry contract (Soroban):** `register(account, name, website)`, `update` and `deactivate`, callable only by the foundation's own account. `register` and `update` extend the entry's storage TTL, and the indexer flags entries close to expiry. No admin, no upgrade function, no funds held. At most one entry per account.
- **Indexer:** ingests registry events and USDC payments to registered foundations (as unified events through `getEvents`, available since Protocol 23), and for each transfer reads the memo from its transaction (`getTransaction`, within RPC retention) to attribute donations from the `spare:<appId>` tag. RPC keeps events for about 7 days by default, so the indexer stores the full history; a documented rebuild script replays it from Horizon (`/accounts/{foundation}/payments` plus each transaction's memo) or Hubble, not from RPC.
- **Public dashboard:** the baseline is a static page per foundation generated from the indexer, with total received through Spare, number of donations, apps that sent them, unattributed payments shown apart, and links to each transaction. A live, auto-refreshing dashboard is stretch work inside this deliverable. No donor addresses are listed.
- **Tests (in CI):** registry auth (only the account itself can register, update or deactivate), duplicate registration, and indexer attribution against fixture transactions, including untagged payments.

**Planned evidence:**
- The registry on mainnet on stellar.expert, with source verified (built with stellar-expert's soroban-build-workflow GitHub Action).
- A demo foundation registered and domain-verified through its `stellar.toml`, at ⟨TODO: demo subdomain⟩. It is an account I control: demo donations return to me and are labelled as demo on the dashboard.
- The dashboard showing the demo app's mainnet donations with transaction links.
- The contract review by the named Stellar Chile developer, published as a GitHub issue that lists every finding with its status (fixed or accepted) and the linked commit.
- A green CI run.

Acceptance is checked at day 30. Keeping the dashboard online afterwards is a commitment, not a deliverable.

**Hypothesis results (reported, not acceptance criteria):** number of outside apps that integrated Spare, number of foundations that registered and verified on their own, and the total donated through Spare during the sprint.
## Risks & mitigations
- **Apps don't adopt it.** Integration has to take minutes: one function call or one wrapper. I will share it with Stellar Chile builders and in the Stellar dev Discord, but the kit is complete and usable without any of them.
- **Fake foundations.** Only domain-verified foundations are offered by the SDK and shown on the dashboard. Domain verification proves control of a website, not that the organization is a real charity, and the dashboard says so; apps can pin their own list of foundations.
- **A user donating without noticing.** The SDK never adds a donation without an explicit yes or a user setting, shows the amount before signing (and on the Ledger screen for hardware wallets), and enforces an app-set maximum.
- **A bundled donation breaking the purchase.** If the foundation's trustline is missing or deauthorized, or the user's balance is short, the whole transaction would fail. The SDK checks both before offering a donation and offers none if either check fails.
- **Soroban donations are not atomic.** The follow-up payment can fail after the main transaction succeeds. The UI says this before the user accepts, and the SDK reports the failure without retrying silently.
- **Wallet compatibility.** The wrapper is tested with Freighter/Varial, LOBSTR and a Ledger through Wallets Kit; other wallets that sign standard transactions work through the SDK.
- **A bug in the registry.** It holds no funds and stores only foundation metadata. If a bug is found, I deploy a v2 registry and the indexer reads both. Mainnet deploy is gated on every listed test passing in CI and every review finding marked fixed or accepted.
- **Review timing.** The registry is frozen and the review requested in week 1. If the review is not in by day 20, the registry still deploys, labelled "unreviewed" in the README, and the review is published as a follow-up.
- **Solo schedule slip.** The dashboard's baseline is already a static page; if the sprint is behind at the end of week 2, the live dashboard is dropped. The SDK, the wrapper, the registry and the demo app stay in scope.
- **Donor privacy.** The `spare:<appId>` memo is public on-chain and links a donor's address to the app they used; the confirmation step tells donors this, and the dashboard shows only totals by app and foundation.
- **Supply-chain attack on the npm packages.** A compromised package could redirect donations. Releases are published with npm provenance from GitHub Actions, with 2FA on the npm account, a committed lockfile and signed git tags.
- **No CLP off-ramp for Chilean foundations.** Stated up front; the kit is global, and foundations in regions with Stellar anchors can cash out today.
## Out of scope
- Holding, pooling or splitting donations: every donation goes straight to one foundation.
- Choosing or vetting charities on behalf of users; legal or tax receipts.
- A browser extension that modifies other wallets' transactions.
- Fiat on- or off-ramps, CLP conversion.
- Marketing, paid acquisition, user incentives.
## Deliverable-aligned budget request
I request **US$2,708** for `spare-sdk`, the Wallets Kit wrapper and the demo app:
- Development: 84 h × US$32/h = US$2,688.
  - `spare-sdk` (classic bundling, fee and memo, Soroban follow-up, verification, trustline and balance checks, caps): 34 h.
  - Wallets Kit wrapper and confirmation UI, including Ledger testing: 20 h.
  - Demo app: 12 h.
  - Tests and CI: 10 h.
  - npm releases, quickstart and recordings: 8 h.
- XLM and USDC for mainnet demo transactions: US$20 (demo donations of a few USDC plus fees; any remainder is reported).

I request **US$2,292** for the registry, the indexer and the dashboard:
- Development: 66 h × US$32/h = US$2,112.
  - Registry contract and tests: 16 h.
  - Indexer, attribution and rebuild script: 22 h.
  - Public dashboard: 18 h.
  - Mainnet deploy, source verification and review fixes: 10 h.
- One month of infrastructure, covering the sprint from the day the indexer goes live: US$180. Hosting for the demo app, dashboard and indexer US$50, indexer database US$20, a paid Stellar RPC plan US$70 (⟨TODO: provider and plan⟩; public RPC endpoints are rate-limited and offer no SLA for continuous `getEvents` and `getTransaction` polling), and XLM for the registry deploy, storage rent and TTL extensions, plus a buffer for a v2 redeploy if the review finds a bug, US$40 (any unspent XLM is reported).

The award is paid in XLM and converted on receipt. Keeping the dashboard and indexer online after the first month (about US$140 a month) is covered by me and is not part of this request. The total request is **US$5,000** for 150 hours over 30 days, working full-time on Spare (about 35 h a week).
## Execution plan
Week 1
Tasks: Build spare-sdk: classic donation bundling, fee and memo, round-up math, caps, trustline and balance checks, stellar.toml verification, with tests in CI. Write the registry contract with its tests, freeze it and request the review. | Done when: the SDK appends a tagged donation to a classic testnet payment in the same transaction and every test passes in CI. | Evidence: CI run, testnet transaction, review request.

Week 2
Tasks: Add the Soroban follow-up flow to the SDK. Build the Wallets Kit wrapper and the demo app on testnet. Test signing with Freighter/Varial, LOBSTR and a Ledger. Publish both packages to npm (testnet-ready) with provenance. | Done when: the demo app completes a classic payment + donation (including with a Ledger) and a Soroban call + follow-up donation on testnet through the wrapper, and both packages install from npm. | Evidence: testnet transactions, Ledger recording, npm links.

Week 3
Tasks: Build the indexer and the static dashboard. Publish the review and deploy the registry to mainnet with source verified. Register and verify the demo foundation. Share the kit with Stellar Chile builders. | Done when: the registry is live on mainnet and the dashboard shows the demo foundation. | Evidence: review issue, mainnet registry, dashboard URL.

Week 4
Tasks: Run the demo app on mainnet (classic + donation, Soroban + follow-up). Show the donations on the dashboard. Record the named quickstart tester's test. Write the README evidence map and final report. | Done when: both mainnet donations appear on the dashboard with transaction links, and a reviewer can check every deliverable from the README. | Evidence: mainnet tx hashes, dashboard URL, recordings, final report.
## Anticipated next step
Apply for a follow-on Instaward: a donation option inside passkey smart-wallet flows, foundation profiles with impact updates, monthly donation summaries for users, and integrations with Stellar apps that agree to try it.
## Constraints acknowledged
- [x] This scope will be completed within 30 days or less.
- [x] Instawards support execution, not open-ended exploration.
- [x] A project may receive no more than two follow-on Instawards.
- [x] Each Instaward is capped at $5,000.
- [x] Total Instawards funding may not exceed $15,000.
