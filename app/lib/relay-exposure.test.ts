import { afterEach, describe, expect, it } from "vitest";
import { Account, Address, Asset, Keypair, Networks, Operation, StrKey, TransactionBuilder, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { checkRelayable, openExposureStroops, type RelayPolicy } from "./relay-policy";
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
const createTx = (contract: string, prizeXlm: number, claims: number) =>
  new TransactionBuilder(new Account(Keypair.random().publicKey(), "1"), { fee: "100", networkPassphrase: PASS })
    .addOperation(
      Operation.invokeContractFunction({
        contract,
        function: "create_chest",
        args: [
          new Address(stranger).toScVal(),
          nativeToScVal(Buffer.alloc(32, 1)),
          new Address(SAC).toScVal(),
          nativeToScVal(XLM(prizeXlm), { type: "i128" }),
          nativeToScVal(claims, { type: "u32" }),
          nativeToScVal(BigInt(NOW + 86400), { type: "u64" }),
        ],
        auth: [addrCred(stranger, contract)],
      }),
    )
    .setTimeout(30)
    .build()
    .toXDR();

const LIMIT = XLM(1000);
const policy = (read: () => Promise<bigint>, over: Partial<RelayPolicy> = {}): RelayPolicy => ({
  registry: REG1,
  registryV2: REG2,
  xlmSac: SAC,
  walletWasmHashHex: WASM,
  chestInfo: async () => null,
  allow: { ids: [], creators: [] },
  openV2: true,
  createLimits: { maxPrizeStroops: XLM(50), maxTotalStroops: XLM(50), maxDeadlineSecs: 30 * 86400, nowSec: NOW },
  exposure: { limitStroops: LIMIT, read },
  ...over,
});

describe("relay exposure soft stop (mainnet creation)", () => {
  it("under the limit: relayed (open creation on v2, stranger creator)", async () => {
    const r = await checkRelayable(createTx(REG2, 10, 5), PASS, policy(async () => XLM(500)));
    expect(r.ok).toBe(true);
  });

  it("exactly at the limit: relayed (limit is inclusive)", async () => {
    const r = await checkRelayable(createTx(REG2, 10, 5), PASS, policy(async () => XLM(950)));
    expect(r.ok).toBe(true);
  });

  it("one stroop over the limit: refused with exposure_limit", async () => {
    const r = await checkRelayable(createTx(REG2, 10, 5), PASS, policy(async () => XLM(950) + BigInt(1)));
    expect(r).toMatchObject({ ok: false, code: "exposure_limit" });
  });

  it("well over the limit: refused", async () => {
    const r = await checkRelayable(createTx(REG2, 10, 5), PASS, policy(async () => XLM(1000)));
    expect(r).toMatchObject({ ok: false, code: "exposure_limit" });
  });

  it("exposure cannot be computed: fails closed with exposure_unavailable", async () => {
    const r = await checkRelayable(
      createTx(REG2, 1, 1),
      PASS,
      policy(async () => {
        throw new Error("rpc down");
      }),
    );
    expect(r).toMatchObject({ ok: false, code: "exposure_unavailable" });
  });

  it("testnet (no exposure policy): never reads exposure, never limited", async () => {
    let reads = 0;
    const p = policy(async () => {
      reads++;
      return XLM(1e9);
    });
    const testnet: RelayPolicy = { ...p, exposure: undefined, allow: undefined, createLimits: undefined, openV2: undefined };
    const r = await checkRelayable(createTx(REG2, 10, 5), PASS, testnet);
    expect(r.ok).toBe(true);
    expect(reads).toBe(0);
  });

  it("a creation refused by other rules does not read exposure; claims are never limited", async () => {
    let reads = 0;
    const read = async () => {
      reads++;
      return XLM(1e9);
    };
    const tooBig = await checkRelayable(createTx(REG2, 60, 1), PASS, policy(read));
    expect(tooBig.ok).toBe(false);
    expect(reads).toBe(0);
    const claim = new TransactionBuilder(new Account(Keypair.random().publicKey(), "1"), { fee: "100", networkPassphrase: PASS })
      .addOperation(Operation.invokeContractFunction({ contract: REG2, function: "claim", args: [nativeToScVal(BigInt(3), { type: "u64" })] }))
      .setTimeout(30)
      .build()
      .toXDR();
    const r = await checkRelayable(claim, PASS, policy(read, { chestInfo: async () => ({ token: SAC, creator: stranger }) }));
    expect(r.ok).toBe(true);
    expect(reads).toBe(0);
  });

  it("without openV2 the mainnet creator allowlist still applies to v2", async () => {
    const r = await checkRelayable(createTx(REG2, 1, 1), PASS, policy(async () => BigInt(0), { openV2: false }));
    expect(r).toMatchObject({ ok: false, reason: expect.stringMatching(/not approved on mainnet/) });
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
  it("ignores closed, expired and exhausted chests; deadline 0 means no expiry", () => {
    expect(openExposureStroops([chest({ closed: true }), chest({ deadline: NOW - 1 }), chest({ claims: 5 })], NOW)).toBe(BigInt(0));
    expect(openExposureStroops([chest({ deadline: 0 })], NOW)).toBe(XLM(30));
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
