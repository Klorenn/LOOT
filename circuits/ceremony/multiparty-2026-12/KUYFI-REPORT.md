# Kuyfi black-box scan of the LOOT testnet registry and verifier (2026-12-03)

Tool: `@kuyfi/kuyfi` v0.1.0 (github.com/alex0tico/kuyfi), Node 22, installed locally with `npm install --prefix <scratch>/kuyfi @kuyfi/kuyfi@0.1.0` (not global).
Targets (testnet deployments of the release wasms, see TESTNET-DRYRUN.md):
- Registry v2 `CARRRV4CE3C2KRTGVUGAW4WH6ET63GIAZ32Z4LOAKIE32OELTYW7FK5O`
- Verifier `CCV2LVDWZFD5OV6SKO3IEOVCNWRZSXTZ2PDTTOSKR6RU7RISFOTJYSXV`

## How it was run

Kuyfi hardcodes testnet (`modules/network.js`: `TESTNET_RPC_URL = https://soroban-testnet.stellar.org`; there is no network flag), so no configuration was needed and mainnet cannot be reached. The headless CLI covers OSINT and Chaos Monkey in one pass, so the interactive TUI was not driven:

```
node .../@kuyfi/kuyfi/dist/cli.js <CONTRACT_ID> --json --pdf
```

Chaos Monkey generates an ephemeral Friendbot-funded keypair per run (no project identity is used). Raw output: `KUYFI-REPORT.json` (the two SecurityReports, keys `registry` and `verifier`); PDFs were generated but not copied into the repo.

## Summary

| Target | Functions | Vectors | Broadcast txs | Critical | High | Medium | Low | Info/SECURE (stdout) | Precondition-fail | Findings |
|---|---|---|---|---|---|---|---|---|---|---|
| Registry v2 | 10 (claim, token, version, verifier, get_chest, create_set, close_chest, create_chest, create_chest_in_set, `__constructor`) | 69 | 4 | 0 | 0 | 0 | 0 | 67 | 0 | 0 |
| Verifier | 2 (verify_proof, vk_fingerprint) | 9 | 0 | 0 | 0 | 0 | 0 | 9 | 0 | 0 |

Kuyfi's stdout counts SECURE vectors as "Info" (67 and 9); the JSON `summary.bySeverity.info` is 0 because SECURE vectors are filtered from findings.

## Triage

No finding was emitted at any severity, so there is no HIGH or CRITICAL to triage. For the record, the signals that could have been mistaken for issues:

| Observation | Kuyfi verdict | Triage against `contracts/chest/src/lib.rs` |
|---|---|---|
| `create_set` with random address as `creator` was broadcast (tx 8784f46e...97ed) and failed on-chain | no finding | Expected: `create_set` calls `creator.require_auth()`; the fabricated address has no signature. Not an access-control gap. |
| `__constructor` listed in the attack surface and probed | SECURE | Soroban reserves `__constructor`; it cannot be invoked after deploy. State is set once at deploy (lib.rs `__constructor`), no `init`. |
| `get_chest(1)` broadcast succeeded | SECURE/info | Read-only; chest 1 existed from the functional run. |
| `claim`, `create_chest`, `create_chest_in_set`, `close_chest` with type-boundary values (0, -1, i128 max/min, empty/oversized bytes) | no finding (per-vector verdicts are not in the JSON) | Inferred from lib.rs: rejected by `require_auth`, `BadAmounts` (`prize <= 0 || max_claims == 0`), `FundingCapExceeded` (checked_mul) and similar before any state change. |

## Limitations and coverage gaps

- Not a formal audit. Zero findings is absence of obvious signals, not assurance.
- Kuyfi's inputs are type-correct but semantically fabricated: random `Address` values cannot satisfy `require_auth`, hold SAC balance or own a chest/set, and the `Proof` is not a valid Groth16 proof. Execution therefore stops at the auth check in `claim`, `create_*`, `create_set` and `close_chest`, and never reaches transfer, cap, deadline, nullifier/`Claimed` or verifier-call logic.
- Consequently Kuyfi did not exercise any of the logic that matters for LOOT: funding cap (#17), deadline bounds (#15), replay (#16, #5), proof/recipient binding (#6), refund in `close_chest`, TTL handling. Those were checked separately by the functional run in TESTNET-DRYRUN.md (14/14 pass).
- The verifier is a stateless pairing check with 2 functions; Kuyfi only sends malformed or boundary arguments, which says nothing about vk correctness. The vk is established by the ceremony and the on-chain `vk_fingerprint` match.
- Call-ordering heuristics are name-based (`REPEATED_CLAIM_SEQUENCE` etc.); 2 ordering invocations ran on the registry, and a repeated claim cannot succeed without a valid first claim.
- Black-box only: no cross-contract analysis (SAC token behaviour), no multi-actor flows, no storage-TTL or resource-limit analysis, testnet only, single run, no randomness seed recorded.
- Version 0.1.0 is early; classification is conservative (inconclusive traps are MEDIUM), so a clean report on auth-gated contracts is expected.

Real issues found: none.
