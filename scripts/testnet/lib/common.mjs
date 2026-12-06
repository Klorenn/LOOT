// Shared by the bootstrap helpers and e2e-claim.mjs. TESTNET / LOCAL QUICKSTART ONLY.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(here, "../../..");
export const OUT_DIR = join(here, "../out");

/** The multi-party ceremony (2026-12) assets: the verifier bootstrap deploys is built from THIS vk. */
export const CEREMONY_DIR = join(ROOT, "circuits/ceremony/multiparty-2026-12");
export const CIRCUIT_WASM = join(ROOT, "circuits/ceremony/release-2026-10-26/app/zk/chest.wasm"); // circuit unchanged since
export const CEREMONY_ZKEY = join(CEREMONY_DIR, "chest_final.zkey");

export const KDF = "argon2id-v1"; // what new registry v2 chests use

export const outPaths = (network) => ({
  pub: join(OUT_DIR, `${network}.json`),
  secrets: join(OUT_DIR, `${network}.secrets.json`),
});

export const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));

/** SDK NetworkConfig for a bootstrapped network (read from out/<network>.json). */
export function sdkNetwork(pub) {
  return {
    name: pub.network, // "local" or "testnet": never "mainnet"
    passphrase: pub.passphrase,
    rpcUrl: pub.rpcUrl,
    horizonUrl: pub.horizonUrl,
    registryV2: pub.registryV2,
    verifier: pub.verifier,
    xlm: pub.xlm,
    friendbotUrl: pub.friendbotUrl,
  };
}

export function refuseMainnet(pub) {
  if (/public global/i.test(pub.passphrase) || pub.network === "mainnet") {
    throw new Error("REFUSING: this tooling never runs against mainnet");
  }
}
