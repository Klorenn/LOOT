# Scout report: contracts/chest

CoinFabrik Scout `cargo-scout-audit` 0.3.17, run in CI (`.github/workflows/ci.yml`, job `scout`) on branch
`ceremony-finalize`, 2026-12-02. The raw report is the `scout-report` artifact of that run.

`dylint_internal` 4.1.2 is patched in CI to clone rust-clippy at `main` instead of `master` (CoinFabrik/scout-audit#350);
without that patch Scout aborts before analyzing anything.

## Summary

| Crate | Status | Critical | Medium | Minor | Enhancement |
| - | - | - | - | - | - |
| chestzk_chest | Analyzed | 0 | 7 | 0 | 1 |

The first analyzed run reported 5 Critical (integer overflow/underflow) and 1 Minor. They were fixed in
`fix(chest): use checked arithmetic for id counter, claims and refund`:

| Location | Before | After |
| - | - | - |
| `next_id` | `id + 1` | `checked_add`, returns `Error::BadAmounts` |
| `ttl_past` | `secs / LEDGER_SECS + 1` | `saturating_add` |
| `claim` | `chest.claims += 1` | `checked_add`, returns `Error::SoldOut` |
| `close_chest` | `prize * (max_claims - claims)` | `checked_sub` + `checked_mul`, return `Error::BadAmounts` |

The release profile already has `overflow-checks = true`, so none of these could wrap silently before the fix: they
would have reverted the transaction. The fix makes the failure an explicit, typed error. No error code was added and the
public ABI is unchanged. `cargo test`: 47/47.

CI now blocks on any Critical finding.

## Triage of remaining findings

| Detector | Impact | Location (`src/lib.rs`) | Status | Reason |
| - | - | - | - | - |
| unsafe-unwrap | Medium | 114 `verifier()` | Accepted | Instance key set in `__constructor`; it cannot be missing. A panic here would only revert the read. |
| unsafe-unwrap | Medium | 118 `token()` | Accepted | Same as above. |
| unsafe-unwrap | Medium | 126 `next_id` | Accepted | `NextId` is set in `__constructor`; it cannot be missing. |
| ineffective-extend-ttl | Medium | 149 `extend_max` | By design | Nullifiers, claimed flags and set owners are small entries extended to the network max on every write so they never archive (anti-replay). |
| ineffective-extend-ttl | Medium | 163 `bump_instance` | By design | Instance storage (verifier, token, counter) is kept at max TTL on every state change. |
| ineffective-extend-ttl | Medium | 273 `create_chest` | By design | `ttl_past` computes a TTL that outlives the deadline plus the close grace; threshold = target extends to exactly that. |
| ineffective-extend-ttl | Medium | 354 `claim` | By design | Same as above. |
| soroban-version | Enhancement | crate | Accepted | `soroban-sdk` 27.0.6 pinned; upgrading changes the reproducible build and is out of scope for this release. |

No High/Critical findings remain.
