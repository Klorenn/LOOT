# LOOT event mode — technical spec and test protocol (testnet)

Companion to the follow-on SOW ([instawards-sow-2.md](instawards-sow-2.md)). The SOW says what ships and how it is accepted; this file says how it is built and measured.

## Organizer flow and limits
- Creating an event requires the organizer's passkey; only the creating passkey can export or close it.
- New passkeys are free, so the binding limits are on money and rate: at most 20 chests and 200 testnet XLM per event, a pool outflow cap of 1,000 testnet XLM per day, at most 2 open events per passkey, and a per-IP rate limit on `/event/new`. All have tests.
- Each event gets a fresh testnet account, created with `CreateAccount` from a relayer-held pool account (Friendbot as fallback). Event metadata lives in the Vercel Blob store the app already uses for chest metadata. The event's secret key is stored AES-GCM-encrypted under a separate environment secret, in a code path that only runs on testnet, and is deleted after close-all. The pool account is rotated whenever the bootstrap kit runs.
- Answers use the existing argon2id derivation and weak-answer checks.

## Live results
- `/event/:code` polls one server route that calls RPC `getEvents` every 3 seconds and caches the result, so any number of viewers makes one RPC call per interval. No new contract.
- Per chest: places left, solves (on-chain), median time to solve, and wrong attempts. Wrong answers fail in the browser against the public fingerprint and never reach the chain, so wrong attempts are client-reported, rate-limited per session and IP, and labelled as estimates.
- CSV export: claims (chest, address, tx hash, time) plus per-chest numbers, including the time from the first claim to the last place taken (a chest emptied in seconds suggests a shared answer).
- Close-all closes every chest once its deadline passes or it is sold out, as `close_chest` requires.

## Event chests in the widget
Event chests render through the existing `@findloot/widget` (one script tag), so a chapter can show an event's chests on its own site; the claim still runs in the findloot.xyz popup.

## Relayer under concurrency
Today the relayer signs every transaction from one source account (`RELAYER_SECRET`, `app/lib/relay-guard.ts:68`), so concurrent claims collide on sequence numbers. It gains a pool of 10 channel accounts it funds; each channel is the source of one in-flight transaction at a time and pays that transaction's fee from its funding (Stellar docs: channel accounts). The rate limiter gets a testnet-only key for the load-test origin.

## Load test (target a)
- 20 chests, 15 places each, 0.5 testnet XLM per place (150 testnet XLM per event). 50 simulated attendees, each attempting 5 chests: 250 valid claims.
- Funding: one Friendbot call, then `CreateAccount` for the other accounts. Load-test events are funded by the harness's own account, not the organizer pool.
- At least 10 attendees use passkey smart wallets (`passkey-kit` 0.19.1). Their claims carry WebAuthn assertions built in Node (authenticator data and client data over the auth challenge, signed with a scripted secp256r1 key); fallback: a Playwright virtual authenticator. G-account attendees sign the Soroban auth entry registry v2 requires from the recipient.
- Waves of at most 10 concurrent submissions (one per channel). A transient RPC error is retried up to 3 times with the same signed transaction; a valid claim counts as lost only if still unconfirmed after that. RPC errors are reported on their own line.
- 50 injected claims, submitted with simulation skipped and before any chest sells out, must fail on-chain with the code the contract's check order gives (`SoldOut` #4 → `AlreadyClaimed` #16 → `NullifierUsed` #5 → proof `InvalidProof` #6):
  - a proof copied from a confirmed claim and resubmitted for another recipient → `#5 NullifierUsed`;
  - a proof built for one address and submitted for another before the first claims → `#6 InvalidProof`;
  - a second claim by the same address → `#16 AlreadyClaimed`.
- Load-test chests use a 1-hour deadline so close-all can run at the end.
- The report stores, per transaction, the signed XDR and the `getTransaction` result, so it can be checked after a testnet reset. `pnpm loadtest --network local` reproduces it on a fresh `stellar/quickstart` network; CI runs a 10-attendee version on every change and uploads the report as an artifact.

## Live-board lag (target b)
A headless browser keeps `/event/:code` open during the load test and records when each transaction hash renders. Lag = render time − ledger close time from `getTransaction`. Pass: p95 ≤ 10 s.

## Phone latency (target c)
- Android (mid-range, model and OS recorded): 20 runs from opening a chest's QR link to a confirmed claim, each in a fresh Chrome profile with a new passkey, split into argon2id, proof, submission and confirmation. Pass: median < 60 s, p90 < 90 s, proof < 25 s at the median.
- iOS: the attendee flow (passkey creation, proof, claim) is run in the Xcode iOS Simulator on a Mac, recorded, plus Playwright WebKit runs in CI. This closes the iOS item left open in the first sprint.
- Baseline on the existing testnet claim flow: open a testnet chest URL with `?benchmark=1` (or append
  `&benchmark=1` before any fragment), claim with a new passkey and read the browser's User Timing entries through
  Chrome remote debugging. Run `performance.getEntriesByType("measure").filter(({name}) => name.startsWith("loot-claim:")).map(({name,duration}) => ({name,duration}))`
  on the original chest page. The successful claim also saves these durations alongside its transaction hash
  in `sessionStorage` under `chestzk.claim.<chestRef>`, so they can be read from the success page.
  Record the phone model, Android and Chrome versions, chest URL, transaction hash and durations. Navigation-to-confirm
  starts when Chrome opens the link, so use a recording for the time from scanning the QR to Chrome navigation.
  The submit-and-confirm measure includes the final HTTP request while the relayer waits for ledger confirmation.
- Fallback: if argon2id + proof + confirmation exceed 40 s on Android, testnet event chests use lighter argon2id settings, still salted per chest and behind the weak-answer check.

## Bootstrap kit (target d)
`scripts/testnet/bootstrap` deploys the verifier built from the ceremony key, deploys registry v2, re-uploads the passkey-kit wallet wasm whose hash the relayer checks (`WALLET_WASM_HASH`, `app/lib/network.ts`), funds the relayer, its channel accounts and the event pool account, writes contract IDs to the app config and seeds the public demo event. CI starts a local `stellar/quickstart` network (Protocol 25 or later, with its own Friendbot), runs the bootstrap, an SDK claim end to end and the 10-attendee load test. Pass: under 15 minutes. The verifier's `vk_fingerprint()` is checked against the ceremony transcript.

## Mainnet readiness (no mainnet work)
- Event mode is gated by one network flag, with a test.
- Fees and resources of a 20-chest testnet event are measured and projected to mainnet XLM.
- `docs/EVENT-MODE-AUDIT-SCOPE.md` lists the code paths an external audit must cover, including the passkey-kit wallet contract, which is not audited.

## Evidence retention
RPC `getEvents` keeps about 7 days by default, and testnet resets wipe everything, so every run's CSV, report, signed XDR and results are committed to `docs/evidence/` the same day.
