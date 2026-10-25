#!/usr/bin/env node
// Loot · TTL upkeep. Extends every long-lived ledger entry the protocol depends on.
//
//   node scripts/ops/ttl-bump.mjs                      # testnet, dry-run
//   NETWORK=mainnet node scripts/ops/ttl-bump.mjs      # mainnet, dry-run (read-only RPC + simulation)
//   NETWORK=mainnet OPS_SECRET=S... node scripts/ops/ttl-bump.mjs --execute
//
// Flags: --execute  --threshold-days 60  --target-days 170  --chunk 20
// Env:   NETWORK=testnet|mainnet  RPC_URL  OPS_SECRET (only with --execute)  FACTORY_ID  PASSKEY_WASM_HASH
//        OPS_PUBLIC (dry-run simulation source; defaults to a throwaway key)  SDK_DIR (dir holding node_modules/@stellar/stellar-sdk)
//
// Covers: factory instance + wasm, chest wasm (chest-one), verifier instance + wasm, factory index
// entries ChestAt(i), every chest instance, and the passkey smart-wallet wasm.
// Not covered: per-chest persistent storage (nullifiers, balances); those are rent-paid by the chest flows.
import { createRequire } from "node:module";
import { readFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");

function loadSdk() {
  const bases = [
    process.env.SDK_DIR && resolve(process.env.SDK_DIR, "package.json"),
    resolve(root, "app/package.json"),
    resolve(process.cwd(), "package.json"),
    resolve(process.cwd(), "app/package.json"),
  ].filter(Boolean);
  for (const b of bases) {
    try { return createRequire(b)("@stellar/stellar-sdk"); } catch {}
  }
  throw new Error("@stellar/stellar-sdk not found. Run `cd app && pnpm install --frozen-lockfile` or set SDK_DIR=<app dir>.");
}
const sdk = loadSdk();
const { rpc, xdr, Contract, Account, Address, Keypair, Operation, TransactionBuilder, Networks, BASE_FEE,
  SorobanDataBuilder, scValToNative, nativeToScVal } = sdk;

// ---- args / env
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const EXECUTE = flag("--execute");
const THRESHOLD_DAYS = Number(opt("--threshold-days", 60));
const TARGET_DAYS = Number(opt("--target-days", 170));
const CHUNK = Number(opt("--chunk", 20));
const NETWORK = (process.env.NETWORK ?? "testnet").toLowerCase();
if (!["testnet", "mainnet"].includes(NETWORK)) throw new Error("NETWORK must be testnet|mainnet");
const PASSPHRASE = NETWORK === "mainnet" ? Networks.PUBLIC : Networks.TESTNET;
const RPC_URL = process.env.RPC_URL ?? (NETWORK === "mainnet" ? "https://mainnet.sorobanrpc.com" : "https://soroban-testnet.stellar.org");
const LEDGERS_PER_DAY = 17280;
const STROOPS = 1e7;

const server = new rpc.Server(RPC_URL, { allowHttp: RPC_URL.startsWith("http:") });
const net = await server.getNetwork();
if (net.passphrase !== PASSPHRASE) throw new Error(`RPC passphrase mismatch: ${net.passphrase}`);

// ---- config
const depFile = resolve(root, `deployments/factory-${NETWORK}.json`);
const dep = existsSync(depFile) ? JSON.parse(readFileSync(depFile, "utf8")) : {};
const FACTORY = process.env.FACTORY_ID ?? dep.factory;
if (!FACTORY) throw new Error(`no factory: set FACTORY_ID or create ${depFile}`);

function passkeyHash() {
  if (process.env.PASSKEY_WASM_HASH) return process.env.PASSKEY_WASM_HASH;
  const f = resolve(root, "app/lib/passkey-client.ts");
  if (existsSync(f)) { const m = readFileSync(f, "utf8").match(/["']([0-9a-f]{64})["']/); if (m) return m[1]; }
  return "97ce047884106b1c6c3bb40b8973cc48db1c4dad95c9e20462bf2c701daa764e";
}
const PASSKEY_HASH = passkeyHash();

// ---- helpers
const hex = (b) => Buffer.from(b).toString("hex");
const keyId = (k) => k.toXDR("base64");
const instanceKey = (id) => new Contract(id).getFootprint();
const codeKey = (h) => xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(h, "hex") }));
const chestAtKey = (i) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
  contract: new Address(FACTORY).toScAddress(),
  key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("ChestAt"), nativeToScVal(i, { type: "u32" })]),
  durability: xdr.ContractDataDurability.persistent(),
}));

const readSrc = new Account(process.env.OPS_PUBLIC ?? Keypair.random().publicKey(), "0");
async function view(contractId, fn, ...args) {
  const tx = new TransactionBuilder(readSrc, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(new Contract(contractId).call(fn, ...args)).setTimeout(30).build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${fn} failed: ${sim.error}`);
  return scValToNative(sim.result.retval);
}
function wasmHashOf(entry) {
  const ex = entry.val.contractData().val().instance().executable();
  return ex.switch().name === "contractExecutableWasm" ? hex(ex.wasmHash()) : null;
}
async function getEntries(keys) {
  const out = new Map();
  for (let i = 0; i < keys.length; i += 200) {
    const res = await server.getLedgerEntries(...keys.slice(i, i + 200));
    for (const e of res.entries) out.set(keyId(e.key), e);
  }
  return out;
}

// ---- network max TTL (state archival setting)
const latest = (await server.getLatestLedger()).sequence;
let maxEntryTtl = NETWORK === "mainnet" ? 3_110_400 : 3_110_400;
try {
  const k = xdr.LedgerKey.configSetting(new xdr.LedgerKeyConfigSetting({ configSettingId: xdr.ConfigSettingId.configSettingStateArchival() }));
  const r = await server.getLedgerEntries(k);
  maxEntryTtl = Number(r.entries[0].val.configSetting().stateArchivalSettings().maxEntryTtl());
} catch (e) { console.error(`warn: could not read max TTL, assuming ${maxEntryTtl}: ${e.message}`); }
const requestedExtendTo = Math.round(TARGET_DAYS * LEDGERS_PER_DAY);
const extendTo = Math.min(requestedExtendTo, maxEntryTtl - 1);
if (extendTo < requestedExtendTo) console.error(`warn: target ${TARGET_DAYS}d clamped to network max (${(extendTo / LEDGERS_PER_DAY).toFixed(1)}d)`);
const thresholdLedgers = Math.round(THRESHOLD_DAYS * LEDGERS_PER_DAY);

// ---- build the watch list
const targets = []; // { label, kind, key }
const add = (label, kind, key) => targets.push({ label, kind, key });

add("factory instance", "instance", instanceKey(FACTORY));
const cfg = await view(FACTORY, "get_config");
const count = Number(await view(FACTORY, "chest_count"));
const chestWasm = hex(cfg.chest_wasm_hash);
add(`chest wasm ${chestWasm.slice(0, 8)}`, "wasm", codeKey(chestWasm));
add(`verifier instance ${cfg.verifier.slice(0, 6)}`, "instance", instanceKey(cfg.verifier));
const facEntries = await getEntries([instanceKey(FACTORY), instanceKey(cfg.verifier)]);
for (const [id, label] of [[FACTORY, "factory"], [cfg.verifier, "verifier"]]) {
  const e = facEntries.get(keyId(instanceKey(id)));
  const h = e && wasmHashOf(e);
  if (h) add(`${label} wasm ${h.slice(0, 8)}`, "wasm", codeKey(h));
}
add(`passkey wallet wasm ${PASSKEY_HASH.slice(0, 8)}`, "wasm", codeKey(PASSKEY_HASH));

const chests = [];
for (let start = 0; start < count; start += 50) {
  const page = await view(FACTORY, "list_chests",
    nativeToScVal(start, { type: "u32" }), nativeToScVal(Math.min(50, count - start), { type: "u32" }));
  chests.push(...page);
}
for (let i = 0; i < count; i++) add(`factory index ChestAt(${i})`, "index", chestAtKey(i));
for (const c of chests) add(`chest ${c.slice(0, 6)}..${c.slice(-4)}`, "chest", instanceKey(c));

// de-dup by key
const seen = new Set();
const uniq = targets.filter((t) => { const id = keyId(t.key); if (seen.has(id)) return false; seen.add(id); return true; });

const entries = await getEntries(uniq.map((t) => t.key));
const rows = uniq.map((t) => {
  const e = entries.get(keyId(t.key));
  if (!e) return { ...t, state: "MISSING" };
  const live = e.liveUntilLedgerSeq ?? 0;
  const days = (live - latest) / LEDGERS_PER_DAY;
  return { ...t, live, days, state: live - latest < thresholdLedgers ? "BUMP" : "ok" };
});

// ---- plan + simulate
const toBump = rows.filter((r) => r.state === "BUMP");
const chunks = [];
for (let i = 0; i < toBump.length; i += CHUNK) chunks.push(toBump.slice(i, i + CHUNK));

let signer = null;
if (EXECUTE) {
  if (!process.env.OPS_SECRET) throw new Error("--execute needs OPS_SECRET");
  signer = Keypair.fromSecret(process.env.OPS_SECRET);
}
async function buildExtend(group) {
  const srcAcc = signer ? await server.getAccount(signer.publicKey()) : readSrc;
  const data = new SorobanDataBuilder().setReadOnly(group.map((g) => g.key)).build();
  return new TransactionBuilder(srcAcc, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(Operation.extendFootprintTtl({ extendTo }))
    .setSorobanData(data).setTimeout(60).build();
}

let totalFee = 0n;
const chunkReports = [];
for (const [i, group] of chunks.entries()) {
  const tx = await buildExtend(group);
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) { chunkReports.push({ i, n: group.length, err: sim.error }); continue; }
  const fee = BigInt(sim.minResourceFee) + BigInt(BASE_FEE);
  totalFee += fee;
  let sent = "";
  if (EXECUTE) {
    const prepared = rpc.assembleTransaction(tx, sim).build();
    prepared.sign(signer);
    const res = await server.sendTransaction(prepared);
    if (res.status === "ERROR") { chunkReports.push({ i, n: group.length, fee, err: `send ERROR ${JSON.stringify(res.errorResult)}` }); continue; }
    let r = await server.getTransaction(res.hash);
    for (let t = 0; t < 30 && r.status === "NOT_FOUND"; t++) { await new Promise((s) => setTimeout(s, 2000)); r = await server.getTransaction(res.hash); }
    sent = `${r.status} ${res.hash}`;
    if (r.status !== "SUCCESS") { chunkReports.push({ i, n: group.length, fee, err: sent }); continue; }
  }
  chunkReports.push({ i, n: group.length, fee, sent });
}

// ---- report
console.log(`network=${NETWORK} rpc=${RPC_URL} ledger=${latest} mode=${EXECUTE ? "EXECUTE" : "DRY-RUN"}`);
console.log(`threshold=${THRESHOLD_DAYS}d target=${(extendTo / LEDGERS_PER_DAY).toFixed(1)}d (max ${(maxEntryTtl / LEDGERS_PER_DAY).toFixed(1)}d) chests=${count}`);
const pad = (s, n) => String(s).padEnd(n);
console.log("\n" + pad("entry", 40) + pad("kind", 10) + pad("live-until", 12) + pad("days", 8) + "action");
for (const r of rows) {
  console.log(pad(r.label, 40) + pad(r.kind, 10) + pad(r.live ?? "-", 12) + pad(r.days != null ? r.days.toFixed(1) : "-", 8) + r.state);
}
console.log(`\n${toBump.length}/${rows.length} entries need a bump in ${chunks.length} tx(s)`);
for (const c of chunkReports) {
  console.log(`  tx ${c.i + 1}: ${c.n} keys, est ${c.fee != null ? (Number(c.fee) / STROOPS).toFixed(4) : "?"} XLM${c.sent ? "  " + c.sent : ""}${c.err ? "  ERROR: " + String(c.err).split("\n")[0] : ""}`);
}
console.log(`total estimated: ${(Number(totalFee) / STROOPS).toFixed(4)} XLM${EXECUTE ? "" : "  (dry-run, nothing sent)"}`);
const missing = rows.filter((r) => r.state === "MISSING");
if (missing.length) console.log(`\nMISSING/archived (needs RestoreFootprint, not handled here): ${missing.map((m) => m.label).join(", ")}`);
process.exit(chunkReports.some((c) => c.err) || missing.length ? 1 : 0);
