# Loot mainnet runbook

Facts (measured 2026-10-25, engram `ops/mainnet-costs`): protocol 29, max entry TTL 180 d, min persistent TTL 120 d,
RPC `https://mainnet.sorobanrpc.com`, XLM = $0.1676. Every script is **dry-run by default**; `--execute` sends.

## 0. Prerequisites
- rustc >= 1.91 (soroban-sdk 27.0.6; `rustup update stable`) or prebuilt wasm via `WASM_DIR`.
- `stellar` CLI 28.x, `jq`, `rg`, `fd`, node >= 22 and `cd app && pnpm install --frozen-lockfile` (the ops scripts use app's `@stellar/stellar-sdk`; set `SDK_DIR=<app dir>` if running from a worktree without node_modules).
- **Post-ceremony verifier deployed on mainnet** (the testnet verifier is single-party and must never be used). Export its id: `VERIFIER_ID=C...`. The deploy script refuses without it.
- Identities: `stellar keys generate loot-deployer` (fund it), ADMIN and TREASURY should be multisig / hardware addresses.

## 1. Commands, in order
```bash
export SOURCE=loot-deployer ADMIN=G... TREASURY=G... VERIFIER_ID=C...
# optional: CREATION_FEE_STROOPS (default 50000000 = 5 XLM), DAILY_FEE_BPS (10), MAX_DURATION_DAYS (30)

scripts/mainnet/deploy.sh                 # 1. dry-run: preflight, wasm hashes, every command, cost estimate
scripts/mainnet/deploy.sh --execute       # 2. upload chest-one, upload factory, deploy factory+constructor (1 tx)
node scripts/mainnet/verify-deployment.mjs   # 3. read-only: get_config + wasm hash vs deployments/factory-mainnet.json
git add deployments/factory-mainnet.json && git commit -m "chore(mainnet): factory deployment"

NETWORK=mainnet OPS_SECRET=S... node scripts/ops/ttl-bump.mjs              # 4. dry-run TTL table (passkey wasm ~67 d left)
NETWORK=mainnet OPS_SECRET=S... node scripts/ops/ttl-bump.mjs --execute    # 5. bump to 170 d
```
Check the printed fees before `--execute`: the default creation fee is the testnet value (5 XLM), the daily fee 0.1%/day.
`deploy.sh --execute` requires explicit `ADMIN`/`TREASURY` and aborts if an uploaded hash differs from the local sha256.
Then set `repo secret OPS_SECRET`, `repo var TTL_EXECUTE=true` (and `FACTORY_ID` if the json is not committed) to arm `.github/workflows/ttl-bump.yml` (weekly, `network` input for manual runs).

## 2. What to fund (XLM, simulated; add ~10% slack)
| Item | XLM |
|---|---|
| chest-one wasm upload | ~17.5 |
| factory wasm upload | ~15.7 |
| factory deploy + constructor | ~0.5 |
| verifier wasm upload + instance (ceremony step, if not already paid) | ~19 |
| passkey smart-wallet wasm `97ce0478...` bump 67 d -> 180 d (42.2 KB) | ~49 |
| first ops bump of the 3 protocol wasms to 170 d | ~2-3 |
| relayer float (claim ~0.03 XLM each, ~1000 claims) | ~50 |
| ops account (TTL upkeep, ~26 XLM/mo incl. passkey wasm, 6 months) | ~160 |
| ADMIN, TREASURY base reserve | 2-5 each |

Deployer: ~85 XLM (uploads + deploy + passkey bump). Ops: ~160 XLM. Relayer: ~50 XLM. Total about 300 XLM (~).

## 3. TTL upkeep math
Measured on mainnet 2026-10-25 (engram `ops/mainnet-costs`, simulated): rent for 120 days of wasm = chest-one 17.51 XLM, factory 15.66, verifier 18.79; passkey wasm (42.2 KB) ~159 XLM/yr.
- Protocol wasms (factory + chest-one + verifier) = 52.0 XLM per 120 d = **~158 XLM/yr = ~13 XLM/month = ~$2.2/mo**.
- Passkey wallet wasm (shared infra, only if we carry it): ~159 XLM/yr = ~13 XLM/month = ~$2.2/mo. Total with it ~26 XLM/month = ~$4.4/mo.
- Instances and index entries are ~1 KB each: well under 0.5 XLM/month per live chest, and closed chests stop being bumped.
- Cost is the rent actually consumed, so cadence does not change it. Max TTL is 180 d, so a yearly one-off bump is impossible; the weekly job (bump when < 60 d left, to 170 d) is the control.
- Note: the per-byte rate implied by these simulated totals is ~120 stroops/byte/day; it does not match the `F ~ 1,190 stroops/KB` figure in the engram note, which would give ~16.7 stroops/byte/day. Totals above are the simulated ones; re-measure with `ttl-bump.mjs` dry-run (it simulates the real ExtendFootprintTTL) before funding.

If a wasm entry expires it is archived and the factory cannot deploy chests (or claims fail): the script reports `MISSING` and exits non-zero; restore it with a RestoreFootprint tx (`stellar contract restore` for contract data; wasm code entries need a footprint-level restore) then re-run.

## 4. Rollback
- Nothing on-chain is deletable. Contracts have no upgrade entrypoint: a bad factory means deploy a new one and point the app at it (`NEXT_PUBLIC_FACTORY_ID`); old chests keep working and their creators can still `close`.
- Admin levers on the factory: `set_fees`, `set_treasury`, `set_chest_wasm` (new chests only), `propose_admin`/`accept_admin`. Setting a very high creation fee (within `check_fees`) is the only soft "pause".
- Failed `--execute` halfway: uploads are idempotent (same hash); re-run. `factory-mainnet.json` is only written after the deploy tx succeeds, and the script refuses to overwrite it.
- Verifier is immutable per factory (set in the constructor). A wrong verifier = redeploy the factory.

## 5. App env (Vercel project for mainnet; separate project/Blob store from testnet)
Switch networks with `NEXT_PUBLIC_STELLAR_NETWORK=testnet|mainnet` (inlined at build: redeploy after changing it). Testnet needs nothing else.
On mainnet the ids come only from env; if any of the four required ones is missing/invalid the app shows a red "configuration incomplete" banner and disables creating and claiming.
```
NEXT_PUBLIC_STELLAR_NETWORK=mainnet
NEXT_PUBLIC_RPC_URL=<your mainnet Soroban RPC>     # primary; https://mainnet.sorobanrpc.com is the built-in fallback
NEXT_PUBLIC_FACTORY_ID=<deployments/factory-mainnet.json .factory>
NEXT_PUBLIC_VERIFIER_ID=<post-ceremony verifier>
NEXT_PUBLIC_TREASURY=<TREASURY>
NEXT_PUBLIC_MAX_PRIZE_PER_PLACE_XLM=10             # beta caps, enforced in /create (defaults 10 / 50)
NEXT_PUBLIC_MAX_TOTAL_PRIZE_XLM=50
RELAYER_SECRET=S...                                # funded mainnet account, ~50 XLM float; or OZ Channels:
RELAYER_API_KEY=... RELAYER_BASE_URL=<mainnet Channels URL>   # BASE_URL is required on mainnet
CRON_SECRET=<random>                               # protects /api/cron/index-claims
LOOT_READ_WRITE_TOKEN=<mainnet Blob store>
RELAY_MAX_FEE_STROOPS=                             # optional, default 200000000 (20 XLM)
```
Mainnet hides the attack demo (page, nav link, /api/attack*) and the legacy registry routes. Friendbot is testnet only: on mainnet the UI shows "Add XLM" (-> /wallet receive).

## 6. Relayer and indexer notes
- `/api/passkey/send` relays only: factory `create_chest`/`close`, chest `claim`/`close` (wasm hash must equal the factory's `chest_wasm_hash`), XLM SAC `transfer` authorized by its sender, and the passkey wallet deploy (wasm `97ce0478...`). One op, no source-account auth, resource fee <= `RELAY_MAX_FEE_STROOPS`. Rate limits (per IP 10/min, global 120/min; `RELAY_RATE_PER_IP_PER_MIN`, `RELAY_RATE_GLOBAL_PER_MIN`) are in-memory per serverless instance: add a Vercel Firewall rate-limit rule on `/api/passkey/send` and `/api/claim` for a real global cap.
- `app/vercel.json` schedules `/api/cron/index-claims` every 15 min (needs a Vercel plan that allows it; Hobby is daily only, change the schedule). Vercel sends `Authorization: Bearer $CRON_SECRET`. The first run backfills the RPC retention window (~7 d) in batches; later runs are incremental. Events older than the RPC retention before the first run are not recoverable. The reader falls back to the live scan when no index exists.
- Run `curl -H "authorization: Bearer $CRON_SECRET" https://<host>/api/cron/index-claims` once after deploy; it reports `caughtUp`.
