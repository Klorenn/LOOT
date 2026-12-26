# Testnet bootstrap kit

One command from an empty network to a working Loot stack. Local quickstart and testnet only: there is no
mainnet mode (the RPC passphrase is checked and `Public Global` is refused). Mainnet deploys stay in
`scripts/mainnet/`.

## What `bootstrap` does

- Checks the ceremony inputs: `verification_key.json` and `chest_final.zkey` against
  `circuits/ceremony/multiparty-2026-12/SHA256SUMS`, and the manifest `vk_sha256` against the pinned value
  `79408e0a...aa9e`.
- Builds `contracts/verifier-mainnet` (the multiparty-2026-12 ceremony key) and `contracts/chest` (registry v2),
  or takes `chestzk_verifier.wasm` and `chestzk_chest.wasm` from `--wasm-dir`.
- Funds a fresh deployer through friendbot, deploys the verifier and registry v2 (constructor: verifier and
  native XLM SAC), and deploys the native SAC first if the network does not have it yet.
- Fails unless the deployed verifier's `vk_fingerprint()` equals the ceremony value. It also checks the registry's
  `verifier()`, `token()` and `version()`.
- Re-uploads the passkey-kit wallet wasm whose hash the relayer checks (`WALLET_WASM_HASH`,
  `app/lib/network.ts`) and prints the hash. The wasm (42 KB) is committed under `scripts/testnet/wasm/`, its
  sha256 is verified against the hash, then it is uploaded to the target network. If the file is missing it is
  fetched read-only from public testnet by hash; `WALLET_WASM=/path` overrides.
- Extends the TTL of the verifier, the registry and the verifier, registry and wallet wasm by 3,000,000 ledgers
  (about 174 days; `TTL_EXTEND_LEDGERS=N` overrides). Without this an idle network archives the verifier and claims
  fail with `claim fee above the relayer cap`. It only covers a fresh deploy: an already deployed stack needs
  `stellar contract restore` and `stellar contract extend` by hand.
- Creates and funds the relayer, 10 channel accounts (`--channels N`) and the event pool account.
- Seeds one demo chest on registry v2 with a known public answer (10 claims of 1 XLM). A demo EVENT is not seeded
  yet (`lib/seed-demo.mjs` keeps the `TODO(event-mode)` hook); the event end-to-end check below creates one.

## Usage

- Local network:
  - `docker run --rm -d -p 8000:8000 stellar/quickstart:testing --local`
  - `scripts/testnet/bootstrap` (default `--network local`, waits for RPC and friendbot)
  - `cd scripts/testnet && npm ci && node e2e-claim.mjs`
- Testnet: `scripts/testnet/bootstrap --network testnet`, then `node e2e-claim.mjs --network testnet`.
- Needs `stellar` (CLI 28.1.0 in CI), `jq`, `curl`, `node` 22 and the pinned rust toolchain (1.92.0 with
  `wasm32v1-none`, picked up from `contracts/*/rust-toolchain.toml`).
- Overrides: `LOCAL_URL` (default `http://localhost:8000`), `RPC_URL`, `HORIZON_URL`, `FRIENDBOT_URL`.
- A re-run refuses to overwrite: move `scripts/testnet/out/<network>.*` away first.

## Event mode end to end (local network)

After a local bootstrap, this runs the code behind the event routes against the local network: a 10-chest event
funded from the pool account, then three attendees claiming at the same time from their QR links, each claim
sourced and paid by its own relayer channel account. It writes `out/local.event.json` (ids and transaction hashes
only: no salts, no secrets).

- `cd app && pnpm install && EVENT_E2E_OUT=../scripts/testnet/out pnpm vitest run lib/event-e2e.local.test.ts`

## Event mode on a testnet deployment

The app needs four server-side secrets for event mode. None of them is `NEXT_PUBLIC_`, none is ever printed:

- `ORGANIZER_SESSION_SECRET` and `EVENT_KEY_SECRET`: two different random strings of 32+ characters
  (`openssl rand -base64 48`). The second one seals each event's account key and salts at rest; losing it makes the
  open events unreadable, and close-all can then no longer recover their funds.
- `RELAYER_CHANNEL_SECRETS`: the channel accounts, comma separated. Without it the relayer account signs every
  claim, as before.
- `EVENT_POOL_SECRET`: the pool account that funds each event account. Without it events are funded by Friendbot.

To write the three network secrets from a bootstrap into a local env file without showing them on screen:

- `jq -r '"RELAYER_SECRET=\(.relayer.secret)\nRELAYER_CHANNEL_SECRETS=\([.channels[].secret]|join(","))\nEVENT_POOL_SECRET=\(.eventPool.secret)"' scripts/testnet/out/testnet.secrets.json >> app/.env.local && chmod 600 app/.env.local`

## Output (`scripts/testnet/out/`, gitignored)

- `<network>.json`: public record. Contract ids, wasm hashes, `vkFingerprint`, public keys of every account, the
  demo chest (id, answer, salt, kdf) and the run time. Safe to share, this is what CI uploads.
- `<network>.env`: the `NEXT_PUBLIC_*` variables the app reads.
- `<network>.secrets.json`: secret keys of the deployer, relayer, channels and event pool. Mode 0600, never
  committed, never printed, never uploaded.

## How the app picks it up

The app reads its network config from environment variables (`app/lib/network.ts`). Nothing in the app config is
edited by the bootstrap. To point an app at the bootstrapped registry, load `out/<network>.env`
(`NEXT_PUBLIC_RPC_URL`, `NEXT_PUBLIC_HORIZON_URL`, `NEXT_PUBLIC_REGISTRY_V2_ID`, `NEXT_PUBLIC_VERIFIER_V2_ID`,
`NEXT_PUBLIC_REGISTRY_VERSION=2`, `NEXT_PUBLIC_TESTNET_V2_MULTIPARTY=1`) into the app's environment, for example `set -a; . scripts/testnet/out/testnet.env; set +a`
before `pnpm dev` in `app/`.

- Fully usable for `--network testnet`.
- `--network local` uses the standalone passphrase, which the app does not support yet (its testnet config has the
  testnet passphrase fixed). Use the JSON record from the SDK or scripts for now.
- The relayer and event pool secrets for the app's `RELAYER_SECRET` come from `<network>.secrets.json`: copy them
  by hand, the kit never echoes them.

## End-to-end claim

`e2e-claim.mjs` claims the demo chest through `@findloot/sdk` (`claimChest`) with a fresh friendbot G-account
(self-claim: it pays and receives), using the ceremony proving key that matches the bootstrapped verifier. It
checks the chest's claim counter grew by one.

## CI

The `bootstrap-local` job in `.github/workflows/ci.yml` runs on `ubuntu-24.04`: starts
`stellar/quickstart:testing --local`, installs stellar-cli, runs the bootstrap and the e2e claim, records the wall
clock from starting quickstart and fails above 15 minutes, and uploads `out/local.json` and the SDK claim log.
The 10-attendee load test is a later addition.

## Known limits

- Assumes the quickstart `testing` image runs Protocol 25 or later (the bootstrap refuses lower).
- The SDK default proving key for non-mainnet networks is the old testnet ceremony, so `e2e-claim.mjs` passes the
  ceremony zkey explicitly.
