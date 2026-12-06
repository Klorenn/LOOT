// Seeds ONE demo chest on registry v2 with a known (public) answer and records it in out/<network>.json.
// The demo answer is public by design: it is the "public demo" the e2e claim opens. Nothing else is secret here.
//
// TODO(event-mode): replace with `seedDemoEvent()` once event mode exists (docs/EVENT-MODE-SPEC.md): create the
// demo event, fund its pool account and register the attendees' chests. Keep this chest as the single-chest smoke test.
import { writeFileSync } from "node:fs";
import { Keypair } from "@stellar/stellar-sdk";
import { basicNodeSigner } from "@stellar/stellar-sdk/contract";
import { createRegistryClient, fingerprintAnswer, randomSalt } from "@findloot/sdk";
import { KDF, outPaths, readJson, refuseMainnet, sdkNetwork } from "./common.mjs";

const PRIZE = 10_000_000n; // 1 XLM in stroops
const MAX_CLAIMS = 10; // the e2e claim uses one; the rest stay open (prize x claims <= 50 XLM)
const ANSWER = "The Third Door";

const network = process.argv[2];
if (!network) throw new Error("usage: seed-demo.mjs <network>");
const p = outPaths(network);
const pub = readJson(p.pub);
refuseMainnet(pub);
const net = sdkNetwork(pub);
const creator = Keypair.fromSecret(readJson(p.secrets).deployer.secret);

const salt = randomSalt();
const { fingerprintHex } = await fingerprintAnswer(ANSWER, salt, KDF);
const registry = createRegistryClient({
  network: net,
  publicKey: creator.publicKey(),
  allowHttp: net.rpcUrl.startsWith("http://"),
  ...basicNodeSigner(creator, net.passphrase),
});
const deadline = BigInt(Math.floor(Date.now() / 1000) + 24 * 3600);
const sent = await (
  await registry.create_chest({
    creator: creator.publicKey(),
    fingerprint: Buffer.from(fingerprintHex, "hex"),
    token: net.xlm,
    prize: PRIZE,
    max_claims: MAX_CLAIMS,
    deadline,
  })
).signAndSend();
const chestId = sent.result.unwrap();

pub.demo = {
  chestId: chestId.toString(),
  answer: ANSWER,
  salt: salt.toString(),
  kdf: KDF,
  prizeStroops: PRIZE.toString(),
  maxClaims: MAX_CLAIMS,
  deadline: deadline.toString(),
  createTx: sent.sendTransactionResponse?.hash ?? null,
};
writeFileSync(p.pub, JSON.stringify(pub, null, 2) + "\n");
console.log(`demo chest ${chestId} created (tx ${pub.demo.createTx})`);
