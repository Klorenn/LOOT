# node-claim

Creates a Loot registry v2 chest on **testnet** and claims it with a second account using `@findloot/sdk`.

```sh
cd examples/node-claim
npm install        # links ../../packages/sdk; run `npm run build` there first
node claim.mjs
```

Both accounts are fresh friendbot keypairs, so nothing needs funding or secrets. The script prints both
transaction hashes (`create tx`, `claim tx`).

It needs the circuit assets `chest.wasm` and `chest_final.zkey` (ceremony build matching the testnet verifier).
By default they are read from `circuits/ceremony/release-2026-10-26/app/zk` in this repo; set `ZK_DIR` to use
another folder.

The chest uses kdf `argon2id-v1`. The salt and kdf are not on-chain: a claimer gets them from the chest's
metadata (the Loot app serves them at `GET /api/chests/{ref}`). Here the script already knows them.
