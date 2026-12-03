# Security review: registry v2 (`contracts/chest`)

## Scope

- Contract: `contracts/chest/src/lib.rs` (LOOT registry v2, `VERSION = 2`), with `contracts/chest/Cargo.toml` (release profile).
- Read for context: `contracts/verifier-mainnet/src/lib.rs` (Groth16 verifier the registry calls), `circuits/chest.circom`,
  `contracts/chest/src/test.rs`, `contracts/chest/src/integration.rs`, and the triaged Scout findings in
  `circuits/ceremony/multiparty-2026-12/SCOUT-REPORT.md`.
- Review items required by the grant SOW (`docs/instawards-sow.md` lines 84-90 and 116): cap checks, overflow handling,
  open creation / close rules, claim path, storage/TTL.
- Out of scope: the circuit's soundness beyond public-input ordering and binding, the trusted setup ceremony, the
  Soroban host's BN254 implementation (curve and subgroup checks), the app, SDK, widget and relayer.

## Commit reviewed

`da1d57dcf3a4c7cebf9e2cdc960d980f6e5dc3c2` (branch `main`).

## Method

Manual, line-by-line reading of every entrypoint and helper in `lib.rs` (437 lines), focused on how an attacker could get
in. For each SOW item I followed every path that can create, claim from or close a chest, checked every arithmetic
operation, and compared the public-input vector the registry builds with the circuit's public signal order
(`[fingerprint, nullifier, chestId, recipient]`) and with the verifier's input validation. I compared the existing tests
against the properties claimed. No code was changed and no cargo commands were run for this review (CI reports 47/47
tests passing at this commit). Line numbers refer to `contracts/chest/src/lib.rs` unless another file is named.

## Findings

No Critical, High or Medium findings.

| ID | Severity | Location | Description | Exploit scenario | Recommended fix |
| - | - | - | - | - | - |
| L-1 | Low | `contracts/chest/src/test.rs:55`, `integration.rs:27` (tests); `lib.rs:222`, `lib.rs:376` (code under test) | Every test runs under `env.mock_all_auths()`. Only `claim` has explicit auth tests (`test.rs:735-808`, `integration.rs:245`). Nothing checks that `create_chest`, `create_chest_in_set`, `create_set` or `close_chest` require the creator's signature. The code is correct today. | This is a regression gap, not something exploitable now. If a refactor drops `chest.creator.require_auth()` (line 376), every test still passes, and then anyone could call `close_chest` once a chest has expired. The refund still goes to `chest.creator`, so funds are not stolen, but the creator loses control. Dropping `creator.require_auth()` (line 222) would let anyone fund a chest from a victim's account, up to the victim's SAC allowance or balance. | Add tests that use `set_auths(&[])` or `mock_auths` signed by a different address for `create_chest`, `create_chest_in_set`, `create_set` and `close_chest`, plus an `env.auths()` assertion that the creator is the authorizer. |
| L-2 | Low | `lib.rs:107-111` | The constructor stores `verifier` and `token` without checking them. The "native XLM only" guarantee (SOW line 86) and the ceremony-key binding therefore depend entirely on the deploy arguments. Neither value can be changed later (no setter exists; see item 4). | Mistake or compromised deploy script: the registry is deployed with a non-native SAC, or with the testnet/legacy verifier, or with a verifier whose key does not match the ceremony. Because the contract is immutable, the mistake is permanent for that deployment. A wrong verifier could accept forged proofs and drain every chest. | Before announcing the deployment, run a check that reads `token()` and compares it with the native asset contract ID for the network, and reads `verifier()` and compares `vk_fingerprint()` with the transcript (`79408e0a...aa9e`). Optionally, pass the expected VK fingerprint to the constructor and assert it there with `invoke_contract(verifier, "vk_fingerprint")`. |
| L-3 | Low | `lib.rs:330-334` | The public inputs contain no domain separation: no registry contract address and no network ID. A proof is valid on any deployment that uses the same verifier key wherever `(fingerprint, group_id, recipient)` matches. Stellar `Address` XDR is the same on testnet and mainnet, and ids come from a counter that every deployment starts at 1. | SOW line 116 plans to "deploy a new registry" if a bug is found. If a creator recreates a chest on the new registry with the same answer and salt (same fingerprint) and it gets the same id, anyone who claimed on the old registry can replay their old proof there, because nullifier and `Claimed` state is per deployment. A proof made for a testnet chest also works on a mainnet chest with the same id and fingerprint. Impact is limited: only the original recipient can use the proof (`require_auth`, line 292), and that recipient already knew the answer. | Document that a fingerprint must never be reused across chests or deployments (the per-chest salt in the app already ensures this). For a future circuit version, bind a registry or network domain value into `chestId`, for example `Poseidon(registry_hash, group_id)`. This needs a new ceremony, so it is not recommended for this release. |
| L-4 | Low | `lib.rs:166-280` (no check on `fingerprint`); `verifier-mainnet/src/lib.rs:82-87` | `fingerprint` is never range-checked at creation. If it is `>= r` (the BN254 scalar modulus), the verifier returns `Err(NonCanonicalPublicInput)` and `invoke_contract` traps, so the chest can never be claimed. Any fingerprint with no known preimage behaves the same way. The same trap happens with a non-canonical `nullifier`: the transaction fails with a host error instead of `Error::InvalidProof`. This fails closed, so no funds are at risk. | A malicious open creator publishes a chest with an unclaimable fingerprint as bait. Players spend effort and fees, and the creator recovers the funds with `close_chest` after the deadline. No funds are lost, but this is a griefing and reputation vector for open creation. | Reject `fingerprint >= r` in `create_inner` with `BadAmounts` or a new error code. The "unknown preimage" case cannot be detected on-chain; the panel listing filters are the mitigation. Note in the SDK docs that a non-canonical nullifier traps instead of returning `InvalidProof`. |
| I-1 | Info | `SCOUT-REPORT.md`, triage of `ineffective-extend-ttl` at `lib.rs:149` | The triage says nullifiers, claimed flags and set owners "never archive". That is not accurate. `extend_max` (lines 147-150) extends them to `max_ttl` only when they are written. After about `max_ttl` ledgers with no write, they archive. Replay is still impossible, because archived persistent entries are not deleted: since Protocol 23, reading an archived key either auto-restores it or traps if it is missing from the footprint, so `has()` never returns false for an archived key. See item 5. | None, as long as Soroban keeps the rule that archived persistent entries are not deleted. | Correct the wording in the Scout triage: "archived entries remain restorable; `has()` cannot observe them as absent". |
| I-2 | Info | `lib.rs:340-344` | The `rejected` event is published just before `return Err(Error::InvalidProof)`. A failed contract call rolls back its events, so this event is never observable on-chain. | None. | Remove it, or note that it only appears in simulation diagnostics. |
| I-3 | Info | `lib.rs:26`, `lib.rs:127` | `Error::NotCreator` (7) is declared but never returned: an unauthorized `close_chest` fails at `require_auth` with a host auth error, not error 7. `next_id` overflow maps to `BadAmounts`, which is misleading but cannot happen in practice (it would take 2^64 creations). | SDK and docs (`app/app/sdk/page.tsx:829`) may tell integrators to expect error 7 for a non-creator close. | Document that a non-creator close fails with an auth error. Optionally mark 7 as reserved, as was done for 10 and 11. |
| I-4 | Info | `lib.rs:244-249` | The cap is per chest. `create_set` and `create_chest_in_set` let one creator open any number of chests at 50 XLM each, and each one is capped. This matches the SOW wording ("total funding per chest") and the stated worst case (SOW line 116, "up to 50 XLM per open chest"). | None beyond the accepted worst case. | No code change. Keep the SOW and README wording "per chest". |
| I-5 | Info | `integration.rs:160-173` vs SOW line 93 | When the same recipient replays a proof, the result is `AlreadyClaimed` (16), because the `Claimed` check at line 315 runs before the nullifier check at line 320. The SOW evidence text expects "the `InvalidProof` or nullifier error". | Evidence mismatch only. | Either update the evidence wording to include `AlreadyClaimed` (16), or replay from a different recipient, which yields `InvalidProof` (6). |
| I-6 | Info | Working tree (untracked) | Untracked, stale snapshot files `contracts/chest/test_snapshots/test/{large_chests_are_accepted_without_a_funding_cap,set_chests_are_also_uncapped,deadline_of_31_days_is_rejected_with_error_15,prize_times_claims_overflow_is_rejected_with_bad_amounts,wrong_token_is_rejected}.1.json` match no current test name. Their names describe an older, uncapped version. | None for the contract. They confuse anyone auditing the repo. | Delete them. |

## Per-scope-item verdict

### 1. Cap checks: PASS

- There is one creation path. `create_chest` (166-185) and `create_chest_in_set` (189-209) both delegate to the private
  `create_inner` (212-280). `create_inner` is not a `pub` entrypoint and no other code writes `DataKey::Chest`. A direct
  contract call cannot skip the checks. `create_set` (134-144) allocates an id and moves no funds.
- Token: line 223 rejects any token other than the one fixed in the constructor (`WrongToken`). Whether that token is
  native XLM is a deploy-time fact (see L-2).
- Deadline: line 227 enforces `now < deadline <= now + 30 days`. `saturating_add` cannot wrap, and `MAX_DEADLINE`
  (line 47) is `2_592_000` seconds.
- Funding: lines 241-249 reject `prize <= 0` and `max_claims == 0`. The total is `prize.checked_mul(max_claims as i128)`;
  an overflow maps to `FundingCapExceeded`, and so does any total above `MAX_TOTAL_FUNDING = 50 * 10^7` stroops (line 49,
  correct for 7 decimals). The `u32 -> i128` cast is lossless.
- All checks run before the token transfer (251-255). Tests: `test.rs:815-918`, `test.rs:572-611`, `test.rs:695`.

### 2. Overflow handling: PASS

- `Cargo.toml:20` has `overflow-checks = true`. Even unchecked arithmetic would trap rather than wrap.
- `next_id` (127): `checked_add`. `ttl_past` (154-158): `saturating_sub` / `saturating_add`. The `u64 -> u32` cast comes
  after `min(max_ttl)`, so it cannot truncate. `claim` counter (351): `checked_add`, and it cannot be reached past
  `max_claims` because of line 306. `close_chest` (387-391): `checked_sub` (cannot underflow because
  `claims <= max_claims`) and `checked_mul` (bounded by the original total, which is at most 50 XLM).
- No other arithmetic exists. `field_from_u64` uses fixed-size slices (426-428). Refund math is in item 3.

### 3. Open creation, creator auth, close rules, refund math: PASS (test gap L-1)

- Any address can create, and `creator.require_auth()` is called first (222). A set owner check guards
  `create_chest_in_set` (230-240). Set ids and chest ids share one counter, so they cannot collide.
- Only the stored creator can close: `chest.creator.require_auth()` (376). The creator is read from storage and is not a
  parameter, so a caller cannot choose who gets the refund.
- Close works only if `timestamp > deadline` or `claims >= max_claims` (381-385). Claim works only while
  `timestamp <= deadline` (303). The boundary at the deadline is exclusive, so claim and close can never both be open
  for the same chest.
- Refund cannot overpay. The deposit is `prize * max_claims`, each claim pays exactly `prize`, and at most `max_claims`
  claims happen (306). The refund is `prize * (max_claims - claims)` and is paid once: `closed = true` is saved before
  the transfer (393-394), and line 378 rejects a second close. After close, claims are refused (300). Per-chest
  accounting is exact, so the pooled contract balance cannot be drained across chests. XLM sent directly to the
  contract is locked forever (Info, harmless).
- Inherent and by design: the creator knows the answer and can claim their own chest with sybil addresses. The SOW
  lists anti-sybil as out of scope.

### 4. Claim path: PASS

- Recipient consent: `recipient.require_auth()` (292). Tests at `test.rs:735-808` and `integration.rs:245`.
- Public-input binding: the vector `[fingerprint, nullifier, group_id, recipient]` (330-334) matches the snarkjs order
  for `circuits/chest.circom` (outputs `fingerprint` and `nullifier` first, then public inputs `chestId` and
  `recipient`). `recipient` is `sha256(xdr(addr))` with the first byte zeroed (417-423), so it is always below `r`.
  The circuit constrains `recipient` (`recipientSq`), so a copied proof with a swapped recipient fails
  (`integration.rs:127`). `chestId` is the group id, so a proof for one group fails on another (`integration.rs:111`).
- Nullifier malleability: the verifier rejects any public input `>= r` (`verifier-mainnet/src/lib.rs:82-87`), so
  `nullifier + r` cannot be used as an alias of the same nullifier.
- Replay and double claim: `Claimed(group_id, recipient)` (314-317) is the authoritative check, one claim per address
  per group, set-wide for sets. The global `Nullifier` key (320-326) blocks exact proof replay. Within a set, all chests
  share `chestId = set_id`, so a proof for chest A of the set verifies for chest B only if B has the same fingerprint.
  Even then, `Claimed` and the shared nullifier block it (`test.rs:358`, `test.rs:506`). Cross-deployment replay: see L-3.
- Verifier immutability: `DataKey::Verifier` is written only in `__constructor` (108). There is no setter, admin or
  upgrade entrypoint (`update_current_contract_wasm` is not used anywhere).
- Failure behaviour: if the verifier returns `false`, claim returns `InvalidProof`. If it returns `Err` (non-canonical
  input), `invoke_contract` traps. Both fail closed (L-4).
- Ordering: the nullifier, `Claimed` and the counter are written (346-354) before the token transfer (357-361). The
  verifier is the only external call before the writes; it is a fixed, trusted, read-only contract, and the Soroban
  host forbids re-entering the contract anyway.

### 5. Storage and TTL: PASS (documentation fix I-1)

- `Nullifier`, `Claimed` and `SetOwner` are extended to the network `max_ttl` on write (147-150, 349-350, 139, 239).
  `Chest` is extended to cover `deadline + 30 days` (153-159, 272-273, 353-354). `LEDGER_SECS = 4` overestimates the
  number of ledgers on mainnet (about 5 s per ledger), which is the safe direction. The result is clamped to `max_ttl`.
- Can an archived nullifier allow replay? No. Persistent entries are archived, not deleted. Since Protocol 23, a
  transaction that touches an archived key must restore it (auto-restore via the footprint) or it traps, so `has()`
  (315, 320) can never see an archived `Claimed` or `Nullifier` entry as absent. Even setting that aside, a chest's
  claim window is at most 30 days, much shorter than `max_ttl`. The `Claimed` check also blocks the same recipient
  independently of the nullifier.
- If a `Chest` entry archives before the creator closes it (after the 30-day grace), it can be restored and then
  closed. Funds are not lost. Instance storage (`Verifier`, `Token`, `NextId`) is extended to max on every create and
  claim (161-164), and can also be restored.
- This verdict assumes the network keeps the Protocol 23+ rule that persistent entries are never deleted.

## Limitations

- This is a self-review by the maintainer with AI assistance. It is **not** an independent third-party audit and does
  not replace the external Stellar Chile developer review required by SOW line 90.
- No tests or tools were run for this review. Test results (47/47) and the Scout results come from CI and were not
  reproduced locally.
- The Soroban host's BN254 operations (point validation, G2 subgroup checks in `pairing_check`), the soundness of the
  circuit and the trusted setup were assumed correct and not reviewed.
- Deployment parameters (the actual `verifier` and `token` passed on mainnet) cannot be checked from source; see L-2.
- Severities reflect the reviewer's judgment. L-3 and L-4 depend on how creators and the app use fingerprints.
