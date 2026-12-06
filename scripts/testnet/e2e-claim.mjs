// End-to-end SDK claim against a bootstrapped network (scripts/testnet/bootstrap). TESTNET / LOCAL ONLY.
// Claims the demo chest with a fresh G-account (self-claim: the claimer pays and receives), through @findloot/sdk,
// with the ceremony (multiparty-2026-12) proving key that matches the bootstrapped verifier.
// Fresh friendbot keypair only: no secret is read from the environment or printed.
//
//   node e2e-claim.mjs [--network local|testnet]      (default local; needs out/<network>.json from bootstrap)
import { existsSync } from "node:fs";
import { Keypair } from "@stellar/stellar-sdk";
import { ChestError, claimChest, createRegistryClient } from "@findloot/sdk";
import { CEREMONY_ZKEY, CIRCUIT_WASM, outPaths, readJson, refuseMainnet, sdkNetwork } from "./lib/common.mjs";

const i = process.argv.indexOf("--network");
const network = i > 0 ? process.argv[i + 1] : "local";
if (!["local", "testnet"].includes(network)) throw new Error("--network must be local or testnet");
const { pub: pubPath } = outPaths(network);
if (!existsSync(pubPath)) throw new Error(`${pubPath} not found: run scripts/testnet/bootstrap --network ${network} first`);
const pub = readJson(pubPath);
refuseMainnet(pub);
if (!pub.demo) throw new Error(`${pubPath} has no demo chest (bootstrap did not finish)`);
const net = sdkNetwork(pub);
const allowHttp = net.rpcUrl.startsWith("http://");
const t0 = Date.now();

const claimer = Keypair.random();
for (let n = 1; ; n++) {
  const r = await fetch(`${pub.friendbotUrl}?addr=${claimer.publicKey()}`);
  if (r.ok) break;
  if (n >= 10) throw new Error(`friendbot ${r.status} after ${n} tries`);
  await new Promise((res) => setTimeout(res, 2000));
}
console.log("claimer", claimer.publicKey());

const chestId = BigInt(pub.demo.chestId);
const reader = createRegistryClient({ network: net, publicKey: claimer.publicKey(), allowHttp });
const before = (await reader.get_chest({ chest_id: chestId })).result.unwrap();

try {
  const claim = await claimChest({
    network: net,
    chestId,
    answer: "  the third DOOR ", // normalization makes this the same answer
    salt: BigInt(pub.demo.salt),
    kdf: pub.demo.kdf,
    wasm: CIRCUIT_WASM,
    zkey: CEREMONY_ZKEY, // NOT the SDK default: the default zkey for non-mainnet names is the old testnet ceremony
    recipientKeypair: claimer,
    onStage: (s) => console.log("claim:", s),
  });
  console.log("claim tx", claim.hash, "ledger", claim.ledger);
} catch (e) {
  if (e instanceof ChestError) console.error(`claim failed: ${e.name} (code ${e.code}): ${e.message}`);
  else console.error("claim failed:", e);
  process.exit(1);
}

// the registry must now count one more claim for this chest
const after = (await reader.get_chest({ chest_id: chestId })).result.unwrap();
const delta = BigInt(after.claims) - BigInt(before.claims);
console.log("chest after claim:", JSON.stringify(after, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
if (delta !== 1n) {
  console.error(`expected the claim counter to grow by 1, got ${delta}`);
  process.exit(1);
}
console.log(`E2E CLAIM OK on ${network} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
