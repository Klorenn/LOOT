# @findloot/sdk

Create, read and claim **Loot** ZK puzzle chests on Stellar (registry v2, XLM, Groth16). A creator locks XLM
behind a secret answer; a claimer proves they know it without revealing it, and the prize goes to the address
bound into the proof.

ESM only, Node >= 20 and modern browsers.

```sh
npm i @findloot/sdk
```

## Networks

```ts
import { networks } from "@findloot/sdk";
networks.testnet; // passphrase, rpcUrl, horizonUrl, registryV2, verifier, xlm
networks.mainnet; // registry v2 + verifier live on Stellar mainnet (real XLM: start small)
```

| network | registry v2 | verifier |
| --- | --- | --- |
| testnet | `CDCUQY2EI3D64YNMHULCIEQE2P4KOCZ2ZTQALZB3GZYPBY5JNQ7WDPMI` | `CCFHJHU2DSVEYXRH7JE457654JB7N2RKDG5A5HJCKT42PZS3ZMMIZPTV` |
| mainnet | `CDPSTFC4LEYHR2UEPK3APZCJQJNPY6XEPWCWVPKRBYUCNDTUR2G7JETD` | `CBYK5HUBYYZ4X7ZK2DPDS3Y7VK2WD7QXM4V7UUJMSHFMFMRFBP7RW6RJ` (vk sha256 `79408e0a...98aa9e`) |

### Proving key per network

Each verifier embeds the verification key of one ceremony, so the proving key (zkey) must match the network.
`claimChest` uses `provingAssets(network)` when you omit `wasm` / `zkey`:

| network | default zkey | sha256 |
| --- | --- | --- |
| mainnet | `https://www.findloot.xyz/zk/mainnet-v2/chest_final.zkey` (multi-party ceremony) | `aae29cb3...b32a0` |
| testnet | `https://www.findloot.xyz/zk/mainnet/chest_final.zkey` (earlier ceremony) | `5ff4aeb2...5db2` |

The wasm (`https://www.findloot.xyz/zk/chest.wasm`) is the same everywhere. Pass `wasm` / `zkey` (path, URL or bytes)
to override, e.g. to self-host. A zkey from the wrong ceremony fails on-chain with `InvalidProof`.

## Quickstart: Node (claim a chest)

```ts
import { Keypair } from "@stellar/stellar-sdk";
import { claimChest } from "@findloot/sdk";

const { hash } = await claimChest({
  network: "testnet",
  chestId: 120n,                 // or chestRef: 1_000_000_120
  answer: "The Third Door",      // normalized for you
  salt, kdf,                     // off-chain chest metadata, see "kdf and salt" below
  // wasm / zkey default to the network's assets (see "Proving key per network"); path, URL or Uint8Array to override
  // wasm: "./chest.wasm", zkey: "./chest_final.zkey",
  recipientKeypair: Keypair.fromSecret(process.env.SECRET!),
});
```

`claimChest` reads the chest (`group_id`), derives the answer with the chest's kdf, proves, signs the recipient
auth entry (`claim` calls `recipient.require_auth()`), submits and returns the tx hash. Pass `feePayer` to let a
relayer pay the fee while the recipient only signs. Contract failures throw a `ChestError` whose `name` is
`AlreadyClaimed`, `SoldOut`, `InvalidProof`, `ChestExpired`, ... and `code` the contract error number.

A full create-and-claim run lives in [`examples/node-claim`](../../examples/node-claim).

### Creating a chest

```ts
import { createRegistryClient, fingerprintAnswer, networks, randomSalt } from "@findloot/sdk";
import { basicNodeSigner } from "@stellar/stellar-sdk/contract";

const salt = randomSalt();
const { fingerprintHex } = await fingerprintAnswer("The Third Door", salt, "argon2id-v1");
const registry = createRegistryClient({
  network: "testnet",
  publicKey: creator.publicKey(),
  ...basicNodeSigner(creator, networks.testnet.passphrase),
});
const tx = await registry.create_chest({
  creator: creator.publicKey(),
  fingerprint: Buffer.from(fingerprintHex, "hex"),
  token: networks.testnet.xlm,
  prize: 10_000_000n,            // stroops
  max_claims: 1,
  deadline: BigInt(Math.floor(Date.now() / 1000) + 86_400),
});
const { result } = await tx.signAndSend(); // result.unwrap() is the chest id
```

Registry limits: deadline in the future and at most 30 days, `prize * max_claims <= 50 XLM`, token fixed to XLM.
Store `salt` and `kdf: "argon2id-v1"` with your chest metadata: claimers need both.

## Quickstart: browser

The answer layer and the prover run in the browser (no `Buffer` in the SDK's own code; bundlers should polyfill
`buffer` for the Stellar SDK). Serve the two circuit assets from your origin.

```ts
import { proveClaim, recipientField } from "@findloot/sdk";

const r = await proveClaim({
  answer, salt, kdf, groupId,          // groupId = chest.group_id from the registry
  recipient: walletAddress,
  wasm: "/zk/chest.wasm",              // relative URLs are fetched by snarkjs
  zkey: "/zk/mainnet-v2/chest_final.zkey", // mainnet registry v2; testnet uses /zk/mainnet/chest_final.zkey
  // or: const { wasm, zkey } = provingAssets("mainnet")
});
// r.proof {a,b,c}, r.nullifier, r.publicSignals: pass to registry.claim, or to prepareClaimAuth / signClaimAuthEntry
// (SEP-43 wallets sign the auth-entry preimage via the SigningCallback form).
```

## kdf and salt

The circuit only checks `Poseidon(answer_field, salt) == fingerprint`. How the text answer becomes
`answer_field` depends on the chest's **kdf**:

| kdf | derivation |
| --- | --- |
| `"v1"` (or absent) | SHA-256 of the normalized answer (numbers as-is). Old chests. |
| `"argon2id-v1"` | argon2id, 19 MiB, t=2, p=1, salted with the chest salt. New v2 chests. |

`salt` and `kdf` are **off-chain**: they live in the chest metadata of the Loot app
(`GET /api/chests/{ref}`; private chests return `saltRequired` instead of the salt). Pass them to `claimChest` /
`proveClaim`. An unknown kdf tag throws `UnknownKdfError`: the SDK never hashes with the wrong scheme. A wrong
kdf or salt shows up as `InvalidProof`.

## API

- Config: `networks`, `resolveNetwork`, `requireMainnetDeployment`, `LEGACY_V1`
- Answer: `normalizeAnswer`, `answerToField`, `deriveAnswerField`, `parseKdf`, `randomSalt`, `fingerprintAnswer`, `poseidon2`, `fieldToHex`, `UnknownKdfError`
- Ids: `refOf`, `splitRef`, `groupIdOf`, `circuitChestId`, `recipientField`, `V2_REF_OFFSET`
- Proving: `proveClaim`, `snarkToContractProof`
- Chain: `createRegistryClient`, `claimChest`, `prepareClaimAuth`, `signClaimAuthEntry`, `checkClaimAuthEntry`, `buildClaimTxWithAuth`, `sendAndWait`, `claimArgsToScVals`
- Errors: `ChestError`, `toChestError`, `contractErrorCode`, `CONTRACT_ERRORS`

## Notes

- One claim per address per chest/set; the registry does not stop one person from using several addresses.
- Testnet only today. Mainnet has no registry v2 yet.
- `npm test` runs the vitest suite (kdf vectors shared with the app, a real ceremony proof fixture and a real
  circuit proof).
