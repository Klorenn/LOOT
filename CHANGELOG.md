# Changelog

Changes to the app, contracts, relayer and scripts. The npm packages keep their own changelogs:
[packages/sdk/CHANGELOG.md](packages/sdk/CHANGELOG.md) and [packages/widget/CHANGELOG.md](packages/widget/CHANGELOG.md).

## Unreleased

### Fixed
- `scripts/testnet/bootstrap` extends the TTL of the verifier, the registry and the verifier, registry and wallet wasm by 3,000,000 ledgers after deploy (`TTL_EXTEND_LEDGERS=N` overrides). On an idle network the verifier was archived and every claim failed with `claim fee above the relayer cap`, because the restore put the fee over the relayer's cap. Seen on public testnet on 2026-12-19, where the verifier was restored by hand.

### Added
- Week 1 evidence: the claim flow in the Xcode iOS Simulator (passkey, proof, claim) with its recording, in `docs/evidence/week1-ios-simulator.md`.
