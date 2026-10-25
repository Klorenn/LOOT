#!/usr/bin/env node
// Read-only check: factory get_config on-chain must match deployments/factory-mainnet.json.
// Usage: node scripts/mainnet/verify-deployment.mjs [path/to/factory-*.json]
// SDK resolution: ./node_modules, ../../app/node_modules, or the main checkout's app/node_modules (SDK_DIR env).
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const file = process.argv[2] ?? resolve(root, "deployments/factory-mainnet.json");
const dep = JSON.parse(readFileSync(file, "utf8"));
const rpcUrl = process.env.RPC_URL ?? dep.rpcUrl ?? (dep.network === "mainnet" ? "https://mainnet.sorobanrpc.com" : "https://soroban-testnet.stellar.org");

function loadSdk() {
  const bases = [process.env.SDK_DIR, resolve(root, "app/package.json"), resolve(root, "package.json")].filter(Boolean);
  for (const b of bases) {
    try { return createRequire(b.endsWith(".json") ? b : resolve(b, "package.json"))("@stellar/stellar-sdk"); } catch {}
  }
  throw new Error("@stellar/stellar-sdk not found; run `pnpm install` in app/ or set SDK_DIR=<dir containing node_modules>");
}
const sdk = loadSdk();
const { rpc, Contract, Account, TransactionBuilder, Networks, scValToNative, BASE_FEE, Keypair } = sdk;

const server = new rpc.Server(rpcUrl, { allowHttp: rpcUrl.startsWith("http:") });
const net = await server.getNetwork();
const bad = [];
const check = (name, ok, got, want) => { console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : `  on-chain=${got} json=${want}`}`); if (!ok) bad.push(name); };
check("network passphrase", net.passphrase === dep.passphrase, net.passphrase, dep.passphrase);
if (dep.network === "mainnet") check("is mainnet", net.passphrase === Networks.PUBLIC, net.passphrase, Networks.PUBLIC);

// Simulate get_config from a throwaway source (read-only; never submitted).
const src = new Account(Keypair.random().publicKey(), "0");
const tx = new TransactionBuilder(src, { fee: BASE_FEE, networkPassphrase: dep.passphrase })
  .addOperation(new Contract(dep.factory).call("get_config")).setTimeout(30).build();
const sim = await server.simulateTransaction(tx);
if (rpc.Api.isSimulationError(sim)) { console.error("get_config simulation failed:", sim.error); process.exit(1); }
const cfg = scValToNative(sim.result.retval);
const hex = (b) => Buffer.from(b).toString("hex");
check("admin", cfg.admin === dep.admin, cfg.admin, dep.admin);
check("treasury", cfg.treasury === dep.treasury, cfg.treasury, dep.treasury);
check("verifier", cfg.verifier === dep.verifier, cfg.verifier, dep.verifier);
check("token", cfg.token === dep.token, cfg.token, dep.token);
check("chest wasm hash", hex(cfg.chest_wasm_hash) === dep.chestWasmHash, hex(cfg.chest_wasm_hash), dep.chestWasmHash);
check("creation fee", String(cfg.creation_fee) === String(dep.fees.creationFeeStroops), cfg.creation_fee, dep.fees.creationFeeStroops);
check("daily fee bps", Number(cfg.daily_fee_bps) === Number(dep.fees.dailyFeeBps), cfg.daily_fee_bps, dep.fees.dailyFeeBps);
check("max duration days", Number(cfg.max_duration_days) === Number(dep.fees.maxDurationDays), cfg.max_duration_days, dep.fees.maxDurationDays);

// Factory instance wasm hash (executable) must match json.
const inst = await server.getLedgerEntries(new Contract(dep.factory).getFootprint());
const exec = inst.entries[0]?.val.contractData().val().instance().executable();
const fh = exec ? hex(exec.wasmHash()) : "(missing)";
check("factory wasm hash", fh === dep.factoryWasmHash, fh, dep.factoryWasmHash);

console.log(bad.length ? `\n${bad.length} mismatch(es)` : "\nall checks passed");
process.exit(bad.length ? 1 : 0);
