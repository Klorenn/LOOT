// LOOT week 4: three MAINNET transactions sent with simulation skipped, each expected to fail on-chain:
//   cap   -> create_chest 60 XLM x 1            -> Error(Contract, #17) FundingCapExceeded
//   dead  -> create_chest 1 XLM x 1, 31 days    -> Error(Contract, #15) BadDeadline
//   steal -> victim's proof for chest 1 submitted by the thief to itself -> Error(Contract, #6) InvalidProof
// Footprint/resources come from simulating a VALID twin of each call; the invalid call reuses them.
// Usage: copy into app/ (for node_modules) and run: node negative-txs.mjs <dry|send> <cap|dead|steal>...
// "send" signs with the `loot-mn-deployer` stellar-cli key. The answer "test123" is the maintainer demo chest 1.
import { execFileSync } from "node:child_process";
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import {
  rpc, Contract, TransactionBuilder, Networks, Address, nativeToScVal, xdr, Keypair, scValToNative,
} from "@stellar/stellar-sdk";
const ROOT = new URL("../../", import.meta.url);
const { proveClaim } = await import(new URL("packages/sdk/dist/index.js", ROOT).href);

const [mode, ...which] = process.argv.slice(2);
const RPC = "https://mainnet.sorobanrpc.com";
const REG = "CDPSTFC4LEYHR2UEPK3APZCJQJNPY6XEPWCWVPKRBYUCNDTUR2G7JETD";
const XLM_SAC = "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA";
const THIEF = "GBLCVZXOJR36M5YC2EX2JU5XDPKA5PVUOJFRMPXPOIRXIQS3NDSB3SP6"; // deployer, signs
const VICTIM = "GBTDED5SE2QAKFQ3Y6NY75QGCKQTQ3Z6H3ZYM4PWUX3X36QMOKEEJFPQ";
const CHEST = 1n, CHEST_REF = 1000000001;
const ZKEY = decodeURIComponent(new URL("circuits/ceremony/multiparty-2026-12/chest_final.zkey", ROOT).pathname);
const WASM = decodeURIComponent(new URL("app/public/zk/chest.wasm", ROOT).pathname);
const OUT = process.env.OUT ?? "negative-txs.out.json";
const out = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : {};

const server = new rpc.Server(RPC);
const reg = new Contract(REG);
const u64 = (n) => nativeToScVal(BigInt(n), { type: "u64" });
const i128 = (n) => nativeToScVal(BigInt(n), { type: "i128" });
const u32 = (n) => nativeToScVal(Number(n), { type: "u32" });
const b32 = (u8) => xdr.ScVal.scvBytes(Buffer.from(u8));
const addr = (a) => new Address(a).toScVal();
const proofVal = (p) => xdr.ScVal.scvMap(["a", "b", "c"].map((k) =>
  new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: b32(p[k]) })));

async function simulate(args, fn) {
  const acc = await server.getAccount(THIEF);
  const tx = new TransactionBuilder(acc, { fee: "100", networkPassphrase: Networks.PUBLIC })
    .addOperation(reg.call(fn, ...args)).setTimeout(120).build();
  return server.simulateTransaction(tx);
}

function sourceAuth(fn, args) {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({ contractAddress: new Address(REG).toScAddress(), functionName: fn, args })),
      subInvocations: [],
    }),
  });
}

/** Union of footprints, max of resources (+30%), so the invalid call has room to run to its check. */
function mergeData(datas) {
  const ro = new Map(), rw = new Map();
  let ins = 0, rb = 0, wb = 0, fee = 0n;
  for (const d of datas) {
    const r = d.resources();
    for (const k of r.footprint().readOnly()) ro.set(k.toXDR("base64"), k);
    for (const k of r.footprint().readWrite()) rw.set(k.toXDR("base64"), k);
    ins = Math.max(ins, r.instructions()); rb += r.diskReadBytes(); wb = Math.max(wb, r.writeBytes());
    const f = BigInt(d.resourceFee().toString()); if (f > fee) fee = f;
  }
  for (const k of rw.keys()) ro.delete(k);
  const res = new xdr.SorobanResources({
    footprint: new xdr.LedgerFootprint({ readOnly: [...ro.values()], readWrite: [...rw.values()] }),
    instructions: Math.ceil(ins * 1.3), diskReadBytes: Math.ceil(rb * 1.5) + 2000, writeBytes: Math.ceil(wb * 1.3),
  });
  const ext = datas[0].ext();
  return { data: new xdr.SorobanTransactionData({ ext, resources: res, resourceFee: xdr.Int64.fromString((fee * 13n / 10n).toString()) }), fee: fee * 13n / 10n };
}

async function sendSkippingSim(name, fn, args, data, fee) {
  const acc = await server.getAccount(THIEF);
  const op = reg.call(fn, ...args);
  op.body().invokeHostFunctionOp().auth([sourceAuth(fn, args)]);
  const tx = new TransactionBuilder(acc, { fee: (BigInt(100) + fee).toString(), networkPassphrase: Networks.PUBLIC })
    .addOperation(op).setSorobanData(data).setTimeout(120).build();
  const sim = await server.simulateTransaction(tx); // evidence only; NOT used to build the tx
  const simError = sim.error ?? null;
  console.log(`[${name}] simulation of the invalid call (not used): ${simError ?? "unexpectedly succeeded"}`);
  console.log(`[${name}] max fee ${(Number(BigInt(100) + fee) / 1e7).toFixed(4)} XLM`);
  out[name] = { simError, maxFeeXlm: Number(BigInt(100) + fee) / 1e7 };
  if (mode !== "send") return;
  const secret = execFileSync("stellar", ["keys", "show", "loot-mn-deployer"], { encoding: "utf8" }).trim();
  tx.sign(Keypair.fromSecret(secret));
  const sent = await server.sendTransaction(tx);
  console.log(`[${name}] send: ${sent.status} ${sent.hash}`);
  let got;
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    got = await server.getTransaction(sent.hash);
    if (got.status !== "NOT_FOUND") break;
  }
  const events = (got.diagnosticEventsXdr ?? []).map((e) => {
    try { return JSON.stringify(scValToNative(e.event().body().v0().data())); } catch { return null; }
  }).filter(Boolean);
  const feeCharged = got.resultXdr ? Number(got.resultXdr.feeCharged().toString()) / 1e7 : null;
  console.log(`[${name}] on-chain: ${got.status}, fee charged ${feeCharged} XLM`);
  console.log(`[${name}] diagnostic: ${events.slice(0, 4).join(" | ")}`);
  Object.assign(out[name], { hash: sent.hash, status: got.status, feeChargedXlm: feeCharged, ledger: got.ledger, diagnostic: events.slice(0, 6) });
}

const now = Math.floor(Date.now() / 1000);
const createArgs = (prizeStroops, days) => [addr(THIEF), b32(crypto.getRandomValues(new Uint8Array(32))), addr(XLM_SAC), i128(prizeStroops), u32(1), u64(now + days * 86400)];

for (const w of which) {
  if (w === "cap" || w === "dead") {
    const valid = await simulate(createArgs(10_000_000, 1), "create_chest");
    if (valid.error) throw new Error("valid twin failed: " + valid.error);
    const { data, fee } = mergeData([valid.transactionData.build()]);
    const args = w === "cap" ? createArgs(600_000_000, 1) : createArgs(10_000_000, 31);
    await sendSkippingSim(w, "create_chest", args, data, fee);
  }
  if (w === "steal") {
    const meta = await (await fetch(`https://www.findloot.xyz/api/chests/${CHEST_REF}?net=mainnet`)).json();
    const common = { answer: "test123", salt: meta.salt, kdf: meta.kdf, groupId: 1, wasm: WASM, zkey: ZKEY };
    const victim = await proveClaim({ ...common, recipient: VICTIM });
    if (victim.fingerprintHex !== meta.fingerprintHex) throw new Error("answer does not match the chest fingerprint");
    const thiefOwn = await proveClaim({ ...common, recipient: THIEF });
    const simV = await simulate([u64(CHEST), addr(VICTIM), b32(victim.nullifier), proofVal(victim.proof)], "claim");
    const simT = await simulate([u64(CHEST), addr(THIEF), b32(thiefOwn.nullifier), proofVal(thiefOwn.proof)], "claim");
    if (simV.error || simT.error) throw new Error("valid twin failed: " + (simV.error ?? simT.error));
    console.log("[steal] victim's own claim and thief's own claim both simulate OK (answer is right)");
    const { data, fee } = mergeData([simV.transactionData.build(), simT.transactionData.build()]);
    // The theft: victim's proof (bound to VICTIM) submitted with recipient = THIEF.
    await sendSkippingSim("steal", "claim", [u64(CHEST), addr(THIEF), b32(victim.nullifier), proofVal(victim.proof)], data, fee);
  }
}
writeFileSync(OUT, JSON.stringify(out, null, 2));
