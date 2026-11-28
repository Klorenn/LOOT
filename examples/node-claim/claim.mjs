// TESTNET ONLY. Creates a registry v2 chest and claims it with a second account, through @findloot/sdk.
// Nothing secret is read from the environment or printed: both accounts are fresh friendbot keypairs.
//
//   npm install && node claim.mjs
//
// Needs the circuit assets (chest.wasm + chest_final.zkey of the ceremony). By default it reads them from this
// repo (circuits/ceremony/release-2026-10-26/app/zk); override with ZK_DIR=/path/to/dir.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair } from "@stellar/stellar-sdk";
import { basicNodeSigner } from "@stellar/stellar-sdk/contract";
import {
  ChestError,
  claimChest,
  createRegistryClient,
  fingerprintAnswer,
  networks,
  randomSalt,
} from "@findloot/sdk";

const net = networks.testnet;
const here = dirname(fileURLToPath(import.meta.url));
const ZK_DIR = process.env.ZK_DIR ?? join(here, "../../circuits/ceremony/release-2026-10-26/app/zk");
const KDF = "argon2id-v1"; // what new registry v2 chests use
const ANSWER = "The Third Door";
const PRIZE = 10_000_000n; // 1 XLM in stroops (cap: prize x claims <= 50 XLM)

async function fund(kp) {
  const r = await fetch(`${net.friendbotUrl}?addr=${kp.publicKey()}`);
  if (!r.ok) throw new Error(`friendbot ${r.status}`);
}

const creator = Keypair.random();
const claimer = Keypair.random();
// RELAYER=1: a third account pays the fee while the claimer only signs the claim auth entry
const relayer = process.env.RELAYER ? Keypair.random() : undefined;
await Promise.all([fund(creator), fund(claimer), ...(relayer ? [fund(relayer)] : [])]);
console.log("creator", creator.publicKey());
console.log("claimer", claimer.publicKey());

// 1. create the chest: fingerprint = Poseidon(answerField, salt), the answer itself never leaves this process
const salt = randomSalt();
const { fingerprintHex } = await fingerprintAnswer(ANSWER, salt, KDF);
const registry = createRegistryClient({
  network: "testnet",
  publicKey: creator.publicKey(),
  ...basicNodeSigner(creator, net.passphrase),
});
const created = await (
  await registry.create_chest({
    creator: creator.publicKey(),
    fingerprint: Buffer.from(fingerprintHex, "hex"),
    token: net.xlm,
    prize: PRIZE,
    max_claims: 1,
    deadline: BigInt(Math.floor(Date.now() / 1000) + 24 * 3600),
  })
).signAndSend();
const chestId = created.result.unwrap();
console.log("create tx", created.sendTransactionResponse?.hash, "chest", chestId.toString());

// 2. claim it with the second account. salt + kdf come from the chest metadata (off-chain); here we know them.
try {
  const claim = await claimChest({
    network: "testnet",
    chestId,
    answer: "  the third DOOR ", // normalization makes this the same answer
    salt,
    kdf: KDF,
    wasm: join(ZK_DIR, "chest.wasm"),
    zkey: join(ZK_DIR, "chest_final.zkey"),
    recipientKeypair: claimer,
    feePayer: relayer,
    onStage: (s) => console.log("claim:", s),
  });
  console.log("claim tx ", claim.hash, "ledger", claim.ledger);
} catch (e) {
  if (e instanceof ChestError) console.error(`claim failed: ${e.name} (code ${e.code}): ${e.message}`);
  else throw e;
  process.exit(1);
}
