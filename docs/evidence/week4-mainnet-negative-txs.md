# LOOT mainnet negative transactions (2026-12-03)

Deliverable 1 asks for two failed mainnet transactions sent with simulation skipped (one over the 50 XLM cap, one with a deadline more than 30 days away), and a replayed/stolen proof submitted to mainnet with simulation skipped, failing with `InvalidProof`. All three below are on registry v2 [`CDPSTFC4…JETD`](https://stellar.expert/explorer/public/contract/CDPSTFC4LEYHR2UEPK3APZCJQJNPY6XEPWCWVPKRBYUCNDTUR2G7JETD), Stellar mainnet, protocol 30.

| Case | Call | Result on-chain | Tx |
|---|---|---|---|
| Over the funding cap | `create_chest` prize 60 XLM × 1 claim, 1-day deadline | `FAILED`, `invokeHostFunctionTrapped`, `Error(Contract, #17)` FundingCapExceeded | [`3acc6c19…3da8`](https://stellar.expert/explorer/public/tx/3acc6c191aadecaf71566de96ff7e510dbbdcaa4d2dff9412aab3f31b2ce3da8) (ledger 65802818) |
| Deadline over 30 days | `create_chest` prize 1 XLM × 1 claim, deadline now + 31 days | `FAILED`, `invokeHostFunctionTrapped`, `Error(Contract, #15)` BadDeadline | [`727882b7…2668`](https://stellar.expert/explorer/public/tx/727882b708238ea12026ef9e71cac5e29db0e0c739a8bb9cf25cb75cc92f2668) (ledger 65802846) |
| Stolen proof | `claim` on chest 1 with a valid proof bound to the victim `GBTDED5S…JFPQ`, submitted by the thief `GBLCVZXO…3SP6` with itself as recipient | `FAILED`, `invokeHostFunctionTrapped`, verifier returned `false`, `Error(Contract, #6)` InvalidProof | [`81cca2ff…07c8`](https://stellar.expert/explorer/public/tx/81cca2ffa66ffc272922dc761a2d6f4ceb8cceb8c132abd58a3e6153a5a407c8) (ledger 65802848) |

## Method

Script: [scripts/mainnet/negative-txs.mjs](../../scripts/mainnet/negative-txs.mjs).

- Each invalid transaction is built **without simulating it**. Its footprint and resource limits come from simulating a valid twin of the same call (a 1 XLM, 1-day chest; for the theft, the victim's own claim and the thief's own claim with its own valid proof), with a margin. The invalid call is then signed and sent as is, so the contract itself rejects it on-chain.
- The script also simulates each invalid transaction, only to record the simulation error next to the on-chain result:
  - cap: `HostError: Error(Contract, #17)`
  - deadline: `HostError: Error(Contract, #15)`
  - stolen proof: `HostError: Error(Contract, #6)`
- The stolen proof is a fresh, unused proof for chest 1 generated with the ceremony proving key. Before the theft, the script checks that the victim's proof simulates successfully for the victim, so the proof is valid and only the recipient binding makes it fail. Chest 1 was not claimed by these transactions.
- The proof for the theft reached verification: the diagnostic events show the verifier call with public inputs `[fingerprint 0b5f7306…, nullifier, chestId 1, recipient = victim]` returning `false`.

## Notes

- One earlier theft attempt ([`010b509d…f1c7`](https://stellar.expert/explorer/public/tx/010b509d5b1fd5455f82830b29611d1dde51297a997cda40781726365d61f1c7)) failed with `invokeHostFunctionResourceLimitExceeded` because the script under-declared read bytes. It is not evidence of the contract check and is listed only for completeness. One earlier deadline transaction was never included in a ledger and cost nothing.
- Total fees charged: 0.0085 XLM from the deployer account.
- Matching tests run in CI (`contracts/chest`): `total_funding_above_50_xlm_is_rejected`, `deadline_above_30_days_is_rejected_and_exactly_30_accepted`, and, with the ceremony proof fixture, `real_proof_is_bound_to_the_recipient` (expects `InvalidProof`) and `real_proof_cannot_be_replayed`.
