# Thirty days of LOOT: taking riddle chests on Stellar from allowlist to open mainnet

LOOT is a treasure hunt game on Stellar. A creator locks XLM in a chest behind a riddle. Whoever knows the answer can claim the prize, and the answer itself never goes on-chain. The app hashes the answer with argon2id into a public fingerprint. When a player claims, their browser builds a Groth16 zero-knowledge proof that they know an answer matching that fingerprint, and a Soroban contract checks the proof before paying out. Each proof is bound to the address of the person who claims, so copying someone else's proof from the mempool gets you nothing.

When Instawards started, LOOT was already live on mainnet, but in a narrow form. Only addresses on an allowlist could create chests. The proving key came from a setup I ran on my own, so everyone had to trust that I deleted my randomness. Using LOOT from another site meant copying code out of the app. The 30-day plan had two deliverables: make the cryptography and the contracts trustworthy enough for anyone to create a chest on mainnet, and make LOOT something other developers can embed.

## What I built

**Deliverable 1: trusted setup, registry v2 and open creation.**

The first piece was a multi-party trusted setup ceremony. Four people contributed, three of them from outside the team. The final randomness came from a beacon announced in advance: drand round 6691286 combined with Stellar ledger 65785400, so nobody could know it ahead of time. The new verifier contract was built from that ceremony key. Its on-chain `vk_fingerprint()` matches the ceremony transcript, so anyone can check the deployed verifier against the ceremony.

On top of that verifier I deployed registry v2. It has no allowlist, no admin, no pause and no upgrade path. Its limits are enforced in the contract itself:

- 50 XLM maximum per chest
- 30-day maximum deadline
- native XLM only

The build is reproducible and source-verified on stellar.expert, and the wasm hashes are in the README. The app and the relayer now let anyone create a chest on mainnet. The relayer stops sponsoring new chests if open funds would pass 1,000 XLM.

To prove it was really open, a wallet outside the team created a chest on mainnet. To prove the limits were real, I sent three transactions that were supposed to fail, with simulation skipped so they reached the network:

- a 60 XLM chest, rejected with error #17
- a chest with a 31-day deadline, rejected with error #15
- a valid proof replayed by a different address, rejected with #6 InvalidProof

All three failures are public on stellar.expert. Together they cost less than 0.01 XLM.

**Deliverable 2: SDK and embeddable widget.**

`@findloot/sdk@0.2.0` is on npm. It covers registry v2 (single chests, sets, quiz chests), argon2id answers and the two-phase claim with `recipient.require_auth()`. It ships config for both mainnet and testnet and picks the right proving key for each network. `@findloot/widget@0.1.0` is a single script tag that renders a chest card on any page. When the player clicks claim, the claim runs in a findloot.xyz popup, and the host page gets the result back over a `postMessage` that checks the sender's origin.

The test that mattered most happened in the last week. A player outside the team opened a plain HTML demo page on a different origin and claimed a mainnet chest through the widget, and the relayer paid the fee. I published a release every week, v0.1.1 through v0.1.4, each with its evidence linked.

## Progress, week by week

- **Week 1** was the ceremony and the security groundwork: the circuit's negative tests on the ceremony fixture, CoinFabrik Scout in CI and a Kuyfi bytecode scan on testnet.
- **Week 2** brought the verifier and registry v2 to mainnet, plus the reproducible build and source verification.
- **Week 3** opened creation in the app and the relayer, got the first chest from an outside wallet, and had the SDK and widget claiming chests on testnet.
- **Week 4** was npm, the mainnet claim through the widget, the negative transactions and the final report.

## Challenges

**Protocol 30 landed mid-sprint.** The app suddenly could not parse ledger data. The fix was upgrading `@stellar/stellar-sdk` to 16.4.x, which shipped in v0.1.2. It was a small change, but nothing worked on either network until I found it.

**Sending transactions meant to fail is harder than sending ones meant to succeed.** RPC simulation refuses to build a transaction that will revert, so I built each one by hand from the footprint of a valid twin. My first stolen-proof attempt failed for the wrong reason, `ResourceLimitExceeded`, because I used the larger footprint's read bytes instead of adding both together. A failure only counts as evidence if it fails with the error you meant to trigger, so I fixed the resources and resent it until the result was #6.

**Passkeys are bound to their domain.** I wanted the widget to run inside an iframe. Passkeys only work on findloot.xyz, so the claim has to happen in a popup on that domain. That changed the design: a popup-blocked fallback, origin checks on every message, and a prompt to switch networks when the player's LOOT network doesn't match the chest's. That last one came out of a real bug, where the popup said "Wrong network" and gave the player no way forward.

**Some things I didn't get to.** No Stellar Chile developer outside the team was available to review the contracts. A fresh-context review agent and Kuyfi stood in for that review, which is not the same as an independent human audit. The ceremony reached the minimum of three outside contributors, not the target of eight participants in total. The widget was only tested on Chrome, not on Safari or iOS. Closing a chest on mainnet isn't in the app yet, so the first mainnet close was signed with Freighter from a small local page. I put all of this in the final report and in LIMITATIONS.md instead of leaving it out.

## Key learnings

**Limits in the contract beat an admin key.** Registry v2 has no admin, so nobody can change the rules, including me. If something goes wrong, the damage is capped: at most 50 XLM per chest, and funds come back to the creator within 30 days. With no admin, players don't have to trust me, and it's a better answer than "trust the maintainer."

**"It should fail" is a claim, and a failed transaction proves it.** Unit tests show the contract rejects bad input in a test environment. A failed transaction on mainnet shows it does so on the real network, and anyone can look it up. I will keep doing this for every limit I add.

**ZK is the easy part for users. The hard parts are keys and networks.** Nobody asked how Groth16 works. The friction came from wallets, the network switch and popups. Most of the widget work ended up being about getting those right, not about the proof.

**Write down the gaps.** Every week I listed what was not done next to what was. It made the final report easy to write and the reviews honest.

## Next steps

- Close chests on mainnet from the app, and fix the dashboard showing a partly claimed, expired chest as fully claimed.
- Test the widget on Safari desktop and iOS Safari, record the run, and host a public widget demo page.
- Get an independent audit of the circuit, the verifier and registry v2 before raising the per-chest cap.
- Run a second, larger ceremony that reaches the target of eight contributors.
- Bring LOOT to communities and events: chests as onboarding quests, where the first thing a new Stellar user does is solve a riddle and receive XLM.

At the end of the program, mainnet exposure is 1 XLM. The contracts are live, both packages are public, and every claim in this article links to a transaction or a file in the repo. The README has a "For reviewers" table that maps each deliverable to its evidence.

Repo: https://github.com/Klorenn/LOOT · App: https://www.findloot.xyz
