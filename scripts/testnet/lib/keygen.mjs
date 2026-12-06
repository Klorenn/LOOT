// Generates the bootstrap accounts and stores their secrets in out/<network>.secrets.json (mode 0600, gitignored).
// Prints PUBLIC keys only, as JSON, on stdout. Secrets are never printed.
//   node lib/keygen.mjs <network> <channels>
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { Keypair } from "@stellar/stellar-sdk";
import { OUT_DIR, outPaths } from "./common.mjs";

const [network, nChannels = "10"] = process.argv.slice(2);
if (!network) throw new Error("usage: keygen.mjs <network> [channels]");
const { secrets } = outPaths(network);
if (existsSync(secrets)) throw new Error(`${secrets} already exists; move it away (it holds the keys of the previous run)`);

const rec = (k) => ({ publicKey: k.publicKey(), secret: k.secret() });
const all = {
  deployer: rec(Keypair.random()),
  relayer: rec(Keypair.random()),
  eventPool: rec(Keypair.random()),
  channels: Array.from({ length: Number(nChannels) }, () => rec(Keypair.random())),
};
mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(secrets, JSON.stringify(all, null, 2) + "\n", { mode: 0o600 });
console.log(
  JSON.stringify({
    deployer: all.deployer.publicKey,
    relayer: all.relayer.publicKey,
    eventPool: all.eventPool.publicKey,
    channels: all.channels.map((c) => c.publicKey),
  }),
);
