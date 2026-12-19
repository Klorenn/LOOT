# LOOT week-1 evidence: claim in the Xcode iOS Simulator (2026-12-19)

Network: Stellar TESTNET only, on the production app (https://www.findloot.xyz, network menu on Testnet). This closes the iOS item left open in the first sprint (SOW follow-on 1, Week 1).

Recording: [week1-ios-simulator-claim.mp4](week1-ios-simulator-claim.mp4) (3 min 11 s, 2.8 MB). It joins two screen recordings of the same Safari session, taken with `xcrun simctl io recordVideo`: passkey creation and wallet deploy (19:03 to 19:04 local), then answer, proof and claim (19:09 to 19:10). The gap between them is the failed attempts described under "Finding".

## Setup

| Item | Value |
|---|---|
| Device | iPhone 17 simulator, iOS 27.2, Xcode 27.3 (27C47) |
| Browser | Safari (the simulator's own) |
| Biometrics | Face ID enrolled in the simulator; each prompt answered with a simulated match |
| Registry v2 | `CDCUQY2EI3D64YNMHULCIEQE2P4KOCZ2ZTQALZB3GZYPBY5JNQ7WDPMI` |
| Verifier | `CCFHJHU2DSVEYXRH7JE457654JB7N2RKDG5A5HJCKT42PZS3ZMMIZPTV` |

## Flow and transactions

| Step | Result |
|---|---|
| Create chest 342 (ref `1000000342`, code `n5zo0gqt`, private link, 1 XLM x 1, argon2id-v1) from a fresh Friendbot account | [c4aef27240eec34d132f4e3ee30bab3c9f46e5516209f4de8ac03916955e6ef1](https://stellar.expert/explorer/testnet/tx/c4aef27240eec34d132f4e3ee30bab3c9f46e5516209f4de8ac03916955e6ef1) |
| "Continue with passkey": Safari saves a new passkey for findloot.xyz, then signs in with it; the relayer deploys the wallet | wallet `CCYCM5K56GV5ZRL75JWBD367AEFVOZQMRO2IDQFGDQKWKHLNKWALLZJS` |
| Type the answer, "Generate proof and claim": argon2id and the Groth16 proof run in Safari | passkey prompt about 8 s after the tap |
| Sign the claim with the passkey; the relayer submits | [595b178a8150b08b2b1e3816eff379b3c0924d6e4c413e28cadbb7c7d483cc54](https://stellar.expert/explorer/testnet/tx/595b178a8150b08b2b1e3816eff379b3c0924d6e4c413e28cadbb7c7d483cc54), ledger 6338911, fee charged 0.5883587 XLM |

The success page showed "Chest #0342 is yours", +1 XLM, and the receipt with the hash above.

## Finding: archived verifier blocked every testnet claim

The first two claim attempts failed with `claim fee above the relayer cap`. The verifier's contract instance and wasm (`8df17eda...05b5`) were archived on testnet (`getLedgerEntries` returned `liveUntilLedgerSeq` 0), so a claim needed a state restore and its simulated fee went over the 5 XLM `claim_v2` cap in `app/lib/relay-fee-cap.ts`. The registry had been archived too: the first chest created that day (chest 341) was charged 7.8311006 XLM, the second 0.1726152 XLM.

Fixed by restoring both entries and extending their TTL by 500,000 ledgers from a throwaway Friendbot account (`GA3HPUXUCCQMFW2C2TWP5E44NUS3MYFS5F2F3O2MWKL3JSAJKII647D4`):

| Step | Tx |
|---|---|
| Restore verifier wasm | [397acb0b05e3342a2734158ac568eb5f5576bcbd5e1675a95ab4058a736e4396](https://stellar.expert/explorer/testnet/tx/397acb0b05e3342a2734158ac568eb5f5576bcbd5e1675a95ab4058a736e4396) |
| Restore verifier instance | [29a7fa8f40abdaad88c39b4607a84627df8ece9a45373c6f73ff65dda7ffb991](https://stellar.expert/explorer/testnet/tx/29a7fa8f40abdaad88c39b4607a84627df8ece9a45373c6f73ff65dda7ffb991) |
| Extend verifier instance (live until ledger 6838896) | [84bdddeba4d23d9d6419480c98341f39a79ff85151cf6007dd907df3fd24e6f2](https://stellar.expert/explorer/testnet/tx/84bdddeba4d23d9d6419480c98341f39a79ff85151cf6007dd907df3fd24e6f2) |
| Extend verifier wasm (live until ledger 6838897) | [e0a40a59f751525b00ec1a5abcc85e4dca9802c4d36912f47a9f3fee2eaebe25](https://stellar.expert/explorer/testnet/tx/e0a40a59f751525b00ec1a5abcc85e4dca9802c4d36912f47a9f3fee2eaebe25) |

Nothing keeps these entries alive between uses, so the same failure returns after the next idle stretch. Only `contracts/chest/src/lib.rs` calls `extend_ttl`; no script or relayer path extends the verifier.

## Limits of this run

- A simulator, not a physical iPhone: Face ID is simulated and the proof runs on the Mac's CPU, so the timings say nothing about real iOS hardware.
- One run. No timing breakdown was recorded (`?benchmark=1` is in PR #44, not yet deployed).
- Tapping the answer field zooms the page in Safari (the input's font size is under 16 px). The flow still works.
- Chest 341 (code `1w64j3ay`) was created first as a private chest and its link salt was not kept, so it cannot be claimed; its 1 testnet XLM stays locked until the deadline (6 hours after creation) and the creator key was discarded.
