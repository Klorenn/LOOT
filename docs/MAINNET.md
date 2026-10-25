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
| ops account (TTL upkeep, ~25 XLM/mo, 6 months) | ~150 |
| ADMIN, TREASURY base reserve | 2-5 each |

Deployer: ~85 XLM (uploads + deploy + passkey bump). Ops: ~150 XLM. Relayer: ~50 XLM. Total about 290 XLM (~$49).

## 3. TTL upkeep math
Empirical rent from the simulations: ~100 stroops per byte per day (passkey: 48.99 XLM / (42,200 B x 113 d); chest-one upload: 17.5 XLM / (11,983 B x 120 d)).
- Protocol wasms: factory 10.7 KB + chest-one 12.0 KB + verifier 18.1 KB = 40.8 KB; passkey wasm 42.2 KB; total ~83 KB.
- 83,000 B x 100 stroops x 30 d = 249 M stroops = **~25 XLM/month = ~$4.2/mo** (about $2 without the passkey wasm, which is shared infra that may be someone else's to pay for).
- Instances and index entries are ~1 KB each: ~0.3 XLM/month per live chest, and chest entries stop being bumped after close.
- Cost is the rent actually consumed, so the weekly cadence (bump when < 60 d left, to 170 d) costs the same as any other schedule. Max TTL is 180 d, so a one-off yearly bump is impossible; the weekly job is the control.

If a wasm entry expires it is archived and the factory cannot deploy chests (or claims fail): the script reports `MISSING` and exits non-zero; restore it with a RestoreFootprint tx (`stellar contract restore` for contract data; wasm code entries need a footprint-level restore) then re-run.

## 4. Rollback
- Nothing on-chain is deletable. Contracts have no upgrade entrypoint: a bad factory means deploy a new one and point the app at it (`NEXT_PUBLIC_FACTORY_ID`); old chests keep working and their creators can still `close`.
- Admin levers on the factory: `set_fees`, `set_treasury`, `set_chest_wasm` (new chests only), `propose_admin`/`accept_admin`. Setting a very high creation fee (within `check_fees`) is the only soft "pause".
- Failed `--execute` halfway: uploads are idempotent (same hash); re-run. `factory-mainnet.json` is only written after the deploy tx succeeds, and the script refuses to overwrite it.
- Verifier is immutable per factory (set in the constructor). A wrong verifier = redeploy the factory.

## 5. App env (names are the contract; the app side is owned elsewhere)
```
NEXT_PUBLIC_STELLAR_NETWORK=mainnet
NEXT_PUBLIC_RPC_URL=https://mainnet.sorobanrpc.com
NEXT_PUBLIC_FACTORY_ID=<deployments/factory-mainnet.json .factory>
NEXT_PUBLIC_VERIFIER_ID=<post-ceremony verifier>
NEXT_PUBLIC_TREASURY=<TREASURY>
RELAYER_SECRET=S...        # or OZ Channels credentials instead
CRON_SECRET=<random>
MAX_PRIZE_PER_PLACE_XLM=<cap>
MAX_TOTAL_PRIZE_XLM=<cap>
```
