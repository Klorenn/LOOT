import test from "node:test";
import assert from "node:assert/strict";
import { Account, Address, Keypair, Networks, Operation, TransactionBuilder, nativeToScVal, xdr, Asset, StrKey } from "@stellar/stellar-sdk";
import { checkRelayable } from "./relay-policy.ts";

const PASS = Networks.TESTNET;
const cid = (n) => StrKey.encodeContract(Buffer.alloc(32, n));
const FACTORY = cid(1);
const SAC = Asset.native().contractId(PASS);
const CHEST = cid(3);
const OTHER = cid(9);
const WALLET = cid(7);
const WASM = "97ce047884106b1c6c3bb40b8973cc48db1c4dad95c9e20462bf2c701daa764e";
const relayer = Keypair.random().publicKey();
const policy = { factory: FACTORY, xlmSac: SAC, walletWasmHashHex: WASM, relayerPublicKey: relayer, isChest: async (a) => a === CHEST };

const addrCred = (addr) =>
  new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(addr).toScAddress(),
        nonce: xdr.Int64.fromString("1"),
        signatureExpirationLedger: 100,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({ contractAddress: new Address(FACTORY).toScAddress(), functionName: "x", args: [] }),
      ),
      subInvocations: [],
    }),
  });
const srcCred = () =>
  new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: addrCred(WALLET).rootInvocation(),
  });

const build = (op, source = Keypair.random().publicKey()) =>
  new TransactionBuilder(new Account(source, "1"), { fee: "100", networkPassphrase: PASS }).addOperation(op).setTimeout(30).build().toXDR();
const call = (contract, fn, args, auth) => Operation.invokeContractFunction({ contract, function: fn, args, auth });
const addr = (a) => new Address(a).toScVal();
const ok = async (x) => (await checkRelayable(x, PASS, policy));

test("allows create_chest authorized by its creator", async () => {
  const v = await ok(build(call(FACTORY, "create_chest", [addr(WALLET)], [addrCred(WALLET)])));
  assert.equal(v.ok, true); assert.equal(v.kind, "create_chest");
});
test("rejects create_chest whose creator did not authorize", async () => {
  assert.equal((await ok(build(call(FACTORY, "create_chest", [addr(WALLET)], [])))).ok, false);
});
test("allows XLM transfer from the authorizing wallet, rejects from someone else", async () => {
  const args = (f) => [addr(f), addr(OTHER), nativeToScVal(10n, { type: "i128" })];
  assert.equal((await ok(build(call(SAC, "transfer", args(WALLET), [addrCred(WALLET)])))).ok, true);
  assert.equal((await ok(build(call(SAC, "transfer", args(OTHER), [addrCred(WALLET)])))).ok, false);
});
test("rejects other token functions (approve, mint…)", async () => {
  assert.equal((await ok(build(call(SAC, "approve", [addr(WALLET)], [addrCred(WALLET)])))).ok, false);
});
test("allows claim/close on a factory chest, rejects on a foreign contract", async () => {
  assert.equal((await ok(build(call(CHEST, "claim", [])))).ok, true);
  assert.equal((await ok(build(call(CHEST, "close", [])))).ok, true);
  assert.equal((await ok(build(call(OTHER, "claim", [])))).ok, false);
});
test("allows factory.close, rejects admin functions", async () => {
  assert.equal((await ok(build(call(FACTORY, "close", [addr(CHEST)])))).ok, true);
  for (const f of ["set_fees", "set_treasury", "set_chest_wasm", "propose_admin"])
    assert.equal((await ok(build(call(FACTORY, f, [])))).ok, false, f);
});
test("rejects source-account auth, multi-op, non-soroban ops and the relayer as source", async () => {
  assert.equal((await ok(build(call(CHEST, "claim", [], [srcCred()])))).ok, false);
  const two = new TransactionBuilder(new Account(Keypair.random().publicKey(), "1"), { fee: "100", networkPassphrase: PASS })
    .addOperation(call(CHEST, "claim", [])).addOperation(call(CHEST, "claim", [])).setTimeout(30).build().toXDR();
  assert.equal((await ok(two)).ok, false);
  const pay = build(Operation.payment({ destination: relayer, asset: Asset.native(), amount: "1" }));
  assert.equal((await ok(pay)).ok, false);
  assert.equal((await ok(build(call(CHEST, "claim", []), relayer))).ok, false);
});
test("wallet deploy only with the Loot wallet wasm", async () => {
  const dep = (hash) => build(Operation.createCustomContract({ address: new Address(Keypair.random().publicKey()), wasmHash: Buffer.from(hash, "hex"), salt: Buffer.alloc(32, 1) }));
  assert.equal((await ok(dep(WASM))).ok, true);
  assert.equal((await ok(dep("aa".repeat(32)))).ok, false);
});
test("rejects garbage", async () => {
  assert.equal((await ok("AAAA")).ok, false);
});
