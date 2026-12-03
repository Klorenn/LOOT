import { afterEach, describe, expect, it } from "vitest";
import { Account, Address, Asset, Keypair, Networks, Operation, StrKey, TransactionBuilder, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { checkExposure, checkRelayable, openExposureStroops, type RelayPolicy } from "./relay-policy";
import { exposureLimitStroops } from "./exposure";

const PASS = Networks.PUBLIC;
const cid = (n: number) => StrKey.encodeContract(Buffer.alloc(32, n));
const REG1 = cid(1);
const REG2 = cid(2);
const SAC = Asset.native().contractId(PASS);
const WASM = "97ce047884106b1c6c3bb40b8973cc48db1c4dad95c9e20462bf2c701daa764e";
const NOW = 1_800_000_000;
const XLM = (n: number) => BigInt(Math.round(n * 1e7));
const stranger = Keypair.random().publicKey();

const root = (contract: string) =>
  new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({ contractAddress: new Address(contract).toScAddress(), functionName: "x", args: [] }),
    ),
    subInvocations: [],
  });
const addrCred = (a: string, contract: string) =>
  new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({ address: new Address(a).toScAddress(), nonce: xdr.Int64.fromString("1"), signatureExpirationLedger: 100, signature: xdr.ScVal.scvVoid() }),
    ),
    rootInvocation: root(contract),
  });
const tx = (contract: string, fn: string, args: xdr.ScVal[]) =>
  new TransactionBuilder(new Account(Keypair.random().publicKey(), "1"), { fee: "100", networkPassphrase: PASS })
    .addOperation(Operation.invokeContractFunction({ contract, function: fn, args, auth: [addrCred(stranger, contract)] }))
    .setTimeout(30)
    .build()
    .toXDR();
const createTx = (contract: string, prizeXlm: number, claims: number) =>
  tx(contract, "create_chest", [
    new Address(stranger).toScVal(),
    nativeToScVal(Buffer.alloc(32, 1)),
    new Address(SAC).toScVal(),
    nativeToScVal(XLM(prizeXlm), { type: "i128" }),
    nativeToScVal(claims, { type: "u32" }),
    nativeToScVal(BigInt(NOW + 86400), { type: "u64" }),
  ]);

const lim = { maxPrizeStroops: XLM(50), maxTotalStroops: XLM(50), maxDeadlineSecs: 30 * 86400, nowSec: NOW };
const policy = (over: Partial<RelayPolicy> = {}): RelayPolicy => ({
  registry: REG1,
  registryV2: REG2,
  xlmSac: SAC,
  walletWasmHashHex: WASM,
  chestInfo: async () => null,
  allow: { ids: [], creators: [] },
  openV2: true,
  createLimits: { ...lim, maxPrizeStroops: XLM(1), maxTotalStroops: XLM(30) },
  createLimitsV2: lim,
  ...over,
});
const LIMIT = XLM(1000);
const exposure = (read: () => Promise<bigint>) => ({ limitStroops: LIMIT, read });

describe("relay verdict: only v2 creations carry funding (exposure applies to v2 only)", () => {
  it("v2 create_chest: funding = prize x claims, creator reported", async () => {
    const r = await checkRelayable(createTx(REG2, 10, 5), PASS, policy());
    expect(r).toMatchObject({ ok: true, fundingStroops: XLM(50), creator: stranger, fingerprintHex: "01".repeat(32) });
  });
  it("v1 create_chest: no funding, so no exposure check", async () => {
    const r = await checkRelayable(createTx(REG1, 1, 5), PASS, policy({ allow: { ids: [], creators: [stranger] } }));
    expect(r.ok).toBe(true);
    expect(r.ok && r.fundingStroops).toBeUndefined();
  });
  it("create_set: no funding, flagged as a set for the per-creator limit", async () => {
    const r = await checkRelayable(tx(REG2, "create_set", [new Address(stranger).toScVal()]), PASS, policy());
    expect(r).toMatchObject({ ok: true, isSet: true, creator: stranger });
    expect(r.ok && r.fundingStroops).toBeUndefined();
  });
  it("claims carry no funding", async () => {
    const claim = tx(REG2, "claim", [nativeToScVal(BigInt(3), { type: "u64" })]);
    const r = await checkRelayable(claim, PASS, policy({ chestInfo: async () => ({ token: SAC, creator: stranger }) }));
    expect(r.ok).toBe(true);
    expect(r.ok && r.fundingStroops).toBeUndefined();
  });
  it("without openV2 the mainnet creator allowlist still applies to v2", async () => {
    const r = await checkRelayable(createTx(REG2, 1, 1), PASS, policy({ openV2: false }));
    expect(r).toMatchObject({ ok: false, reason: expect.stringMatching(/not approved on mainnet/) });
  });
});

describe("checkExposure soft stop (mainnet creation)", () => {
  it("under the limit: passes", async () => {
    expect((await checkExposure(XLM(50), exposure(async () => XLM(500)))).ok).toBe(true);
  });
  it("exactly at the limit: passes (inclusive)", async () => {
    expect((await checkExposure(XLM(50), exposure(async () => XLM(950)))).ok).toBe(true);
  });
  it("one stroop over the limit: refused with exposure_limit", async () => {
    expect(await checkExposure(XLM(50), exposure(async () => XLM(950) + BigInt(1)))).toMatchObject({ ok: false, code: "exposure_limit" });
  });
  it("well over the limit: refused", async () => {
    expect(await checkExposure(XLM(50), exposure(async () => XLM(1000)))).toMatchObject({ ok: false, code: "exposure_limit" });
  });
  it("exposure cannot be computed: fails closed with exposure_unavailable", async () => {
    const r = await checkExposure(
      XLM(1),
      exposure(async () => {
        throw new Error("rpc down");
      }),
    );
    expect(r).toMatchObject({ ok: false, code: "exposure_unavailable" });
  });
});

describe("openExposureStroops", () => {
  const chest = (o: Partial<{ prize: bigint; maxClaims: number; claims: number; deadline: number; closed: boolean }> = {}) => ({
    prize: XLM(10),
    maxClaims: 5,
    claims: 2,
    deadline: NOW + 100,
    closed: false,
    ...o,
  });
  it("sums unclaimed prize x remaining claims of open chests", () => {
    expect(openExposureStroops([chest(), chest({ claims: 0 })], NOW)).toBe(XLM(30) + XLM(50));
  });
  it("ignores closed, expired and exhausted chests", () => {
    expect(openExposureStroops([chest({ closed: true }), chest({ deadline: NOW - 1 }), chest({ claims: 5 })], NOW)).toBe(BigInt(0));
  });
});

describe("exposureLimitStroops", () => {
  const old = process.env.RELAY_MAX_EXPOSURE_XLM_MAINNET;
  afterEach(() => {
    if (old === undefined) delete process.env.RELAY_MAX_EXPOSURE_XLM_MAINNET;
    else process.env.RELAY_MAX_EXPOSURE_XLM_MAINNET = old;
  });
  it("defaults to 1000 XLM and is configurable by env", () => {
    delete process.env.RELAY_MAX_EXPOSURE_XLM_MAINNET;
    expect(exposureLimitStroops()).toBe(XLM(1000));
    process.env.RELAY_MAX_EXPOSURE_XLM_MAINNET = "250.5";
    expect(exposureLimitStroops()).toBe(XLM(250.5));
    process.env.RELAY_MAX_EXPOSURE_XLM_MAINNET = "junk";
    expect(exposureLimitStroops()).toBe(XLM(1000));
  });
});
