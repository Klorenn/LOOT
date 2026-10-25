# @chestzk/sdk

SDK for [ChestZK](https://github.com/Klorenn/ChestZK): one contract per puzzle chest on Stellar (testnet), prize in native XLM, claims proven with Groth16 (BN254) and sealed to the solver's address.

Lives in `packages/sdk` (the repo's existing location).

```ts
import { createChest, quoteCreate, claim, close, getChest, listChests, keypairSigner } from "@chestzk/sdk";

const creator = keypairSigner("S...creator secret");
const q = await quoteCreate({ amountPerSlotXlm: 2, slots: 3, durationDays: 3, creator: creator.publicKey });
// q: prize, 5 XLM creation fee, exact fee reserve (0.1%/day x days, unused part refunded), simulated network cost

const { chestAddress } = await createChest({ question: "Capital of Portugal?", answer: "Lisboa",
  amountPerSlotXlm: 2, slots: 3, durationDays: 3, signer: creator });
const { txHash } = await claim({ chestAddress, answer: "lisboa", recipient: "G... or C...", signer: feePayer });
console.log(await getChest(chestAddress), (await listChests()).length);
await close({ chestAddress, signer: creator }); // unclaimed prize + unused fee reserve back to creator
```

## Model

- `Chest` contract per chest; `ChestFactory.create_chest` deploys, initializes and funds it (the factory never holds funds).
- Creator pays: prize (`amount x slots`, untouchable by fees), 5 XLM creation fee to the treasury, and a prepaid fee reserve (`prize x 0.1% x days`, exact). Daily fees come only from the reserve; winners always get exactly `amountPerSlot`.
- Answers are normalized (trim, lowercase, strip accents, remove all spaces) and hashed `Poseidon(answerField, salt)`. The factory has no salt parameter, so the salt is derived from the on-chain question (`saltFromQuestion`).
- The proof's `chestId` is the field of the chest contract address; `recipient` is the field of the winner address, so a copied proof cannot pay anyone else.
- Nullifier = Poseidon(playerSecret, chestId). The circuit does NOT bind `playerSecret` to the recipient: it stops replaying one proof, it is NOT anti-Sybil. Anyone who knows the answer can claim several slots with different secrets. `claim` generates a random secret and returns it; store it if you need it.
- Salt = sha256(question) is public, so the only secret is the answer: use a high-entropy answer. A short or common answer (a word, a number, a date) can be brute-forced from the on-chain fingerprint in seconds, and the prize taken.
- `Signer = { publicKey, signTransaction, submit? }`: use `keypairSigner` for a G account or provide `submit` to go through a relayer (OZ Channels). `claim` needs no signature from the recipient, so passkey (C...) recipients are paid via any fee-paying signer.
- Proof generation needs the circuit artifacts: browser `/zk/chest.wasm` + `/zk/chest_final.zkey`; Node `CHESTZK_ZK_DIR` (default `app/public/zk`) or the `circuit` option.
- On testnet, deploying a chest costs tens of XLM in Soroban rent; `quoteCreate` shows the simulated figure.

Scripts: `npm test`, `npm run e2e` (create, claim, close on testnet using `chestzk-e2e-*` stellar-cli identities).

MIT
