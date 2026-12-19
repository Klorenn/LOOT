# Instawards Week 1 · Event mode

A fresh Stellar Quickstart instance on Protocol 30 bootstrapped in 129 seconds on the local Mac. The bootstrap checked the deployed verifier against the multiparty ceremony fingerprint, created the registry v2 and uploaded the passkey wallet Wasm. It funded the relayer, event pool and 10 channel accounts and created demo chest 1.

The SDK confirmed one claim in 4.9 seconds. The chest's on-chain claim counter moved from 0 to 1.

- Local ledger 118, transaction `e59ddb8dcc2f94c68db3de65c18242d466f87e21d5e502242407a5525b5d8f38`
- Local CLI 30.0.1, Rust 1.92.0. The [GitHub Actions job on main](https://github.com/Klorenn/LOOT/actions/runs/47697710291) passed in 128 seconds with CLI 28.1.0. The [organizer PR run](https://github.com/Klorenn/LOOT/actions/runs/47699843761) passed the same job in 91 seconds. Its separate browser job failed while reserving chest metadata because Vercel suspended the CI Blob store.

The organizer entry point at `/event/new` is gated to testnet. PR #44 verifies a single-use WebAuthn challenge against the on-chain wallet signer, issues an HTTP-only session and rate-limits sign-in by IP. The event budget policy checks chest count, funding per event, open events per organizer and daily pool outflow. Chrome with a virtual authenticator deployed a wallet on public testnet, signed in, retained the session across reload and returned to an unauthenticated session after sign-out. The Week 2 creation endpoint still needs to apply these checks to persistent reservations before funding events.

The [Android measurement procedure](../EVENT-MODE-SPEC.md#phone-latency-target-c) uses the existing testnet claim flow. Physical phone runs are pending.

The browser end-to-end test passed against public testnet with an active Blob store. After disabling the proof button until the chest metadata is available, Chrome confirmed two claims with the same passkey wallet across reload and a third with a demo G-account.

- Passkey claim A: `3c91d40b0f3d588314d8d01bc50e95e824eeb8912f3e04e4b965e59a89630e66`
- Passkey claim B after reload: `b85bc3e77415b59f2e82b3c1aab966d6fd161523670fd5a4402eaa6c1aa7c6f2`
- Demo account claim C: `7a9a4753929cef31d96d99777673500360c1a52fd9d587ef04007a75f611b3ed`

The existing claim flow ran in the Xcode iOS Simulator (iPhone 17, iOS 27.2, Safari) against public testnet: a new passkey, the proof in the browser and a confirmed claim. The [recording and transactions](../evidence/week1-ios-simulator.md) are in the evidence folder. The first attempts failed because the testnet verifier had been archived, which pushed the claim fee over the relayer cap; it was restored by hand and the bootstrap kit now extends contract TTLs after deploy.

- iOS Simulator passkey claim: `595b178a8150b08b2b1e3816eff379b3c0924d6e4c413e28cadbb7c7d483cc54`
