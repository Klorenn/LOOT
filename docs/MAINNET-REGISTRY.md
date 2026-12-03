# Mainnet: registry + ceremony verifier

Mainnet runs on the REGISTRY contract (`contracts/chest`) with the post-ceremony Groth16 verifier. Only the contracts are
deployed by script; the sample chest is created by Pau from `/create` on the mainnet site (30 claims x 1 XLM, with an expiry).

## Verifier (ceremony)
`contracts/verifier-mainnet/` now holds the verifier generated from the 2026-12 multiparty ceremony key
(`circuits/ceremony/multiparty-2026-12`, PR #22); the 2026-10 single-contributor verifier deployed below came from
`circuits/ceremony/release-2026-10-26/verifier` (frozen). The historical 2026-10 build was done like the
release, with plain cargo, NOT `stellar contract build` (that changes the wasm bytes):

```bash
cd contracts/verifier-mainnet && cargo +stable build --release --target wasm32v1-none
shasum -a 256 target/wasm32v1-none/release/chestzk_verifier.wasm   # 8df17eda8f2f901a9636804e0e173586723420d38af6407974218b53f98905b5
```
`contracts/verifier` is the single-party TESTNET verifier and must never reach mainnet (the script refuses its VK fingerprint).
Prover assets: mainnet serves `/zk/mainnet/chest_final.zkey` (ceremony); testnet keeps `/zk/chest_final.zkey`.

## Deploy
```bash
export PATH=$HOME/.cargo/bin:$PATH
SOURCE=loot-mn-deployer scripts/mainnet/deploy-registry.sh            # dry-run: builds, simulates uploads, prints the budget
SOURCE=loot-mn-deployer scripts/mainnet/deploy-registry.sh --execute   # sends (refuses unless every preflight passes)
node scripts/mainnet/verify-registry.mjs                               # read-only check against deployments/registry-mainnet.json
```
Order: upload verifier, deploy verifier, upload registry, deploy registry, `init(admin, verifier)` immediately, read the instance
back (admin and verifier must match or the script stops), then write `deployments/registry-mainnet.json` (never overwritten).
`contracts/chest` has a separate `init` (no constructor), so there is a short front-run window; the post-init check catches it
and the instance is abandoned. Preflight: SOURCE funded, passphrase = PUBLIC, wasm sha256 vs pin, ceremony VK present.

Fees (simulated 2026-10-26): verifier upload 19.26 XLM, registry upload 15.09 XLM, deploy x2 ~0.5 each and init ~0.05 (estimates,
not simulable before the wasm exists). About 35.4 XLM of fees; keep the deployer above ~38 XLM. The sample chest prize is funded by
the creator account (Pau), not the deployer; the relayer float (8 XLM now) is funded separately.

## Deployed (2026-10-26, by the team lead from a pinned worktree)
Record: `deployments/registry-mainnet.json`. `verify-registry.mjs` all OK (init by our admin, a second init rejected, ceremony VK).

| Item | Id / tx |
|---|---|
| Verifier (ceremony, wasm 8df17eda…) | `CALYISOENO2N4575DWF2K2PHB5UAEHCWI5ZJCZXYNHC4OXYHJWVBGZKY` |
| Registry | `CCMMITTW22KQHEYLZUFXDSWF3JJC36A2KIYQU6T2C6YGDAFXMEIQ64QP` |
| Token (native XLM SAC) | `CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA` |
| Verifier upload tx | `2e8ffc74c2101bf696e15fe29a22afb82fd7b377ed5f4d108834a71f6e065434` |
| Verifier deploy tx | `b9d8730cf0427a65834f1036490c89a114fb6c79ce68eaa7925513de581114a6` |
| Registry upload tx | `60ec5c4515e8aaca528f6998d79252531b4f180fcf89d6555e4ae35b2e1d08fc` |
| Registry deploy tx | `efa584ab7fa43fa5aea20fb1f45ecd71515a56a9faa3bbbcafad0536cf55beba` |
| init tx | `24a48a856de1a53d6df808ce022f3403a9faccd28af32bc918d6eadea6d7cab8` |

Real cost: 29.93 XLM (below the 35.4 simulated). **Mainnet needs `STELLAR_INCLUSION_FEE` >= 200** (the CLI default of 100 timed out).
No chest was created by the script.

## Sample chest (created from /create, not by the script)
30 claims x 1 XLM = 30 XLM locked. `/create` requires an expiry in the future (deadline 0 is refused) and mainnet caps it at
30 days. The creator gets the unclaimed prize back with `close_chest`, but only AFTER the deadline or once all places are claimed
(a chest with no deadline would never be refundable).

## App configuration (one domain, both networks)
findloot.xyz serves testnet and mainnet. Visitors switch with the Testnet/Mainnet button (cookie `loot_net`; testnet by default;
`?net=mainnet|testnet` in a shared link sets it and redirects to the clean URL, share links always carry it).
**Never set `NEXT_PUBLIC_STELLAR_NETWORK=mainnet` in production**: it only changes the default network for visitors without a cookie.
Mainnet is enabled once these server env vars exist (otherwise the switch reads "Mainnet (coming soon)"):

```
MAINNET_REGISTRY_ID=<deployments/registry-mainnet.json .registry>
MAINNET_VERIFIER_ID=<deployments/registry-mainnet.json .verifier>
MAINNET_RPC_URL=<mainnet Soroban RPC>      # sent to browsers: use a domain-restricted key
RELAYER_SECRET_MAINNET=S...                # never falls back to RELAYER_SECRET (testnet)
MAINNET_SAMPLE_CHEST_ID=                   # optional explicitly enabled id (unset = none; #1 is not assumed)
MAINNET_LISTED_IDS=                        # optional extra enabled ids (csv)
MAINNET_CREATOR_ALLOWLIST=G...,G...        # who may store chest metadata on mainnet (reserve) — add the creator wallet(s)
MAINNET_MAX_PRIZE_PER_PLACE_XLM=1          # beta caps (defaults 1 / 30)
MAINNET_MAX_TOTAL_PRIZE_XLM=30
```

## Mainnet relayer limits
- A chest is relayed/listed only if its id is enabled OR its ON-CHAIN creator is in `MAINNET_CREATOR_ALLOWLIST` (anyone can create
  chest #1 on the public registry). `create_chest` through the relayer also requires an allowlisted creator.
- Allowlist (`lib/relay-policy.ts`): registry `create_chest` (token = native XLM SAC, prize <= per-claim cap, prize x claims <= total
  cap, deadline in the future and <= 30 days), `claim` / `close_chest` only for ENABLED chest ids whose on-chain token is the XLM
  SAC, SAC `transfer` from the authorizing wallet, passkey wallet deploy (wasm 97ce0478…). One op, no source-account auth, no fee-bump.
- `/api/claim` applies the same chest checks, uses ~100 stroops inclusion (10000 only on TRY_AGAIN) and refuses to sign if
  simulated resource fee + inclusion exceed the cap.
- Fee cap of the FINAL tx: 0.3 XLM (`RELAY_MAX_FEE_STROOPS_MAINNET`); wallet deploy 1 XLM (`RELAY_MAX_DEPLOY_FEE_STROOPS_MAINNET`)
  until its real mainnet cost is measured (the first registration logs `[passkey/send] minResourceFee`; lower the cap then).
- Max 60 sponsored passkey registrations (Blob markers `relay/mainnet/registrations/`, token `LOOT_READ_WRITE_TOKEN`); sponsoring stops
  below 3 XLM of effective relayer balance (Horizon, cached 10 s, in-flight fees subtracted); `/api/relayer/status` is `no-store`
  and reports `sponsoring:false` on errors. Rate limits: mainnet 10/min per IP, 120/min global; testnet 60/min per IP.
- Blob: testnet keys unchanged (`chests/<id>.json`, `pending/<fp>.json`); mainnet uses `mainnet/chests/…`, `mainnet/pending/…`.

## Mainnet metadata (`/api/chests/meta`)
On mainnet `reserve` is accepted only when the declared creator is in `MAINNET_CREATOR_ALLOWLIST`; `confirm` additionally needs the
on-chain creator to equal the declared one (always) and either the chest id to be enabled or the creator to be allowlisted.
With an empty allowlist nobody can create a chest from /create on mainnet: set it before Pau creates the sample chest.

## Open creation on registry v2 (mainnet)
Open when `MAINNET_REGISTRY_VERSION=2` AND both `MAINNET_REGISTRY_V2_ID` and `MAINNET_VERIFIER_V2_ID` are set (one derived flag, `openV2` in `lib/testnet-features.ts`; a staged v2 id alone opens nothing). Then any creator can create v2 chests and sets via the relayer; v1 keeps the allowlist and the beta caps.
- Exposure soft stop: relayed v2 chest creation is refused (503 `exposure_limit`, or `exposure_unavailable` if it cannot be computed) when open funds + the new chest exceed `RELAY_MAX_EXPOSURE_XLM_MAINNET` (default 1000 XLM). Open funds = sum of unclaimed prize x remaining claims of v2 chests that are not closed/expired/exhausted. They come from a snapshot stored in the private Blob store (`relay/exposure/<registry>.json`, shared by all instances, so a cold instance does not start from zero): it is refreshed in the background (`after()`) when older than 60 s, re-reading open chests and new ids in bounded batches. Up to 24 new ids are read inline (bounded) and persisted; ids that could not be read, or more new ids than that, count at 50 XLM each until read (a chest holds at most 50 XLM). A background refresh also runs whenever there are unseen ids (at most every ~8 s, shared through the snapshot). Ids that read as missing stay holes and are dropped only after a re-read made after 10 minutes still says missing (a lagging RPC), archived chests are not counted, and creations approved but not yet visible on chain are added as pending entries, matched to the chest by funding when it shows up (not counted twice) or reconciled by a later refresh. Runs after the persistent gate and the relayer balance check. Claims are never limited.
- Sponsored claims on v2 need a prize >= `MIN_SPONSORED_PRIZE_XLM_MAINNET` (default 0.1 XLM, read from the chain) and at most `RELAY_CLAIMS_PER_CHEST_PER_DAY_MAINNET` (default 100) claims per chest per day; the quota slot is taken only after the claim simulated successfully (proof and `require_auth` verified), right before submit, and given back if the submit fails. `create_set` is limited per creator (`RELAY_CREATE_SET_PER_CREATOR_PER_DAY_MAINNET`, default 20/day, slot released if the relay fails); metadata reserve per IP (`META_RESERVE_PER_IP_PER_DAY_MAINNET`, default 30/day).
- Accepted limits: (1) check-then-act race: concurrent relayed creations can each pass the check before either is recorded as pending, and the snapshot can be up to 60 s old, so it is a soft stop, not an invariant; (2) capital-lock DoS: anyone can fund chests directly on the contract (not relayed) and lock exposure up to the limit, which blocks relayed creation until they are claimed, closed or expire; direct creation by wallets that pay their own fee is not affected; (3) Sybil create_set flood: the per-creator limit is per address, so many addresses can still bump the registry id counter; the cost is bounded work (unseen ids count at 50 XLM each until read, which can make the soft stop stricter for a while) and relayer fees; (4) capital-backed claim drain: an attacker who funds a chest with a prize at or above the minimum can have the relayer sponsor claims on it, up to the per-chest daily quota; the cost to the relayer is the network fee of those claims, bounded by the quota, the global rate limits and the fee cap.
