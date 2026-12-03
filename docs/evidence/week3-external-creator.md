# LOOT mainnet chest created by a wallet outside the allowlist (2026-12-03)

Week 3 "done when" in [docs/instawards-sow.md](../instawards-sow.md) asks for open creation live on mainnet, with creator addresses as evidence. Deliverable 1 asks for "a mainnet chest created through open creation by a wallet outside the allowlist".

Read on-chain with `get_chest` (read-only simulation against `https://mainnet.sorobanrpc.com`) on registry v2 [`CDPSTFC4…JETD`](https://stellar.expert/explorer/public/contract/CDPSTFC4LEYHR2UEPK3APZCJQJNPY6XEPWCWVPKRBYUCNDTUR2G7JETD), and from Horizon.

| Chest | Link | Creator | Create tx | Prize | Notes |
|---|---|---|---|---|---|
| v2 #2 (ref 1000000002) | [findloot.xyz/chest/34binvtq](https://www.findloot.xyz/chest/34binvtq?net=mainnet) | [`GCLIUGHW…DGPN`](https://stellar.expert/explorer/public/account/GCLIUGHWZK75INDCRXQJDMYWZ2VKMLJPUHQHUU2A7FNBKSZJGQF5DGPN) | [`242e257b…88a1`](https://stellar.expert/explorer/public/tx/242e257b1c942deebf37cc9f081f2bcbab6342cc1178ddcb8e8eeb692b0288a1), 2026-12-03 11:45 UTC | 1 XLM × 1 | **External wallet.** Not the v1 allowlisted creator, not the deployer, not in this repo. Source and fee account of the tx are the creator itself. |
| v2 #1 (ref 1000000001) | [findloot.xyz/chest/rl9x373e](https://www.findloot.xyz/chest/rl9x373e?net=mainnet) | `GBTDED5S…JFPQ` | [`636a9376…ea41`](https://stellar.expert/explorer/public/tx/636a9376ac9e422495f2b87560677d3429fa43ff278fcf73477a8900be30ea41), 2026-12-03 11:38 UTC | 1 XLM × 1 | Maintainer wallet (the old v1 allowlisted creator). Does not count as external. Used as the week 4 widget demo chest. |

The v1 allowlist (`deployments/registry-mainnet.json`) allowed only `GBTDED5S…JFPQ`. Registry v2 has no allowlist, so chest #2 shows that any wallet can create a chest on mainnet.
