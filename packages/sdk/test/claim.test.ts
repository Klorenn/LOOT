import { describe, expect, it } from "vitest";
import { Address, Keypair, xdr } from "@stellar/stellar-sdk";
import {
  AUTH_VALID_LEDGERS,
  ChestError,
  UnknownKdfError,
  checkClaimAuthEntry,
  claimArgsToScVals,
  claimChest,
  contractCodeFromDiagnostics,
  sendAndWait,
  signClaimAuthEntry,
  toChestError,
  type ClaimArgs,
} from "../src/index.js";

const PASS = "Test SDF Network ; September 2015";
const CONTRACT = "CDCUQY2EI3D64YNMHULCIEQE2P4KOCZ2ZTQALZB3GZYPBY5JNQ7WDPMI";

function diagEvent(code: number) {
  const A = xdr as any;
  return new A.DiagnosticEvent({
    inSuccessfulContractCall: false,
    event: new A.ContractEvent({
      ext: new A.ExtensionPoint(0),
      contractId: null,
      type: A.ContractEventType.diagnostic(),
      body: new A.ContractEventBody(
        0,
        new A.ContractEventV0({
          topics: [A.ScVal.scvSymbol("error"), A.ScVal.scvError(A.ScError.sceContract(code))],
          data: A.ScVal.scvString("escalating Ok(ScErrorType::Contract) frame-exit to Err"),
        }),
      ),
    }),
  }) as xdr.DiagnosticEvent;
}

describe("contract codes in failed transactions", () => {
  it("reads the contract error from diagnostic events (objects or base64)", () => {
    expect(contractCodeFromDiagnostics([diagEvent(4)])).toBe(4);
    expect(contractCodeFromDiagnostics([diagEvent(16).toXDR("base64")])).toBe(16);
    expect(contractCodeFromDiagnostics([])).toBeNull();
    expect(contractCodeFromDiagnostics(undefined)).toBeNull();
  });

  it("sendAndWait puts Error(Contract, #N) in the message so toChestError maps it", async () => {
    const server = {
      sendTransaction: async () => ({ status: "PENDING", hash: "abc" }),
      getTransaction: async () => ({ status: "FAILED", diagnosticEventsXdr: [diagEvent(4)] }),
    };
    const err = await sendAndWait(server as never, {} as never).catch((e) => e);
    expect(err.message).toContain("Error(Contract, #4)");
    expect(err.hash).toBe("abc");
    const ce = toChestError(err);
    expect(ce.name).toBe("SoldOut");
    expect(ce.code).toBe(4);
  });

  it("sendAndWait keeps the plain message when there is no contract error", async () => {
    const server = {
      sendTransaction: async () => ({ status: "PENDING", hash: "abc" }),
      getTransaction: async () => ({ status: "FAILED" }),
    };
    const err = await sendAndWait(server as never, {} as never).catch((e) => e);
    expect(err.message).toBe("transaction abc failed");
  });
});

describe("checkClaimAuthEntry structural check", () => {
  const kp = Keypair.random();
  const args: ClaimArgs = {
    chestId: 1n,
    recipient: kp.publicKey(),
    nullifier: new Uint8Array(32),
    proof: { a: new Uint8Array(64), b: new Uint8Array(128), c: new Uint8Array(64) },
  };
  const unsigned = () =>
    new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
        new xdr.SorobanAddressCredentials({
          address: new Address(kp.publicKey()).toScAddress(),
          nonce: xdr.Int64.fromString("1"),
          signatureExpirationLedger: 0,
          signature: xdr.ScVal.scvVoid(),
        }),
      ),
      rootInvocation: new xdr.SorobanAuthorizedInvocation({
        function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
          new xdr.InvokeContractArgs({
            contractAddress: new Address(CONTRACT).toScAddress(),
            functionName: "claim",
            args: claimArgsToScVals(args),
          }),
        ),
        subInvocations: [],
      }),
    });

  it("rejects an unsigned entry by default but accepts it with allowUnsigned", () => {
    const x = unsigned().toXDR("base64");
    expect(() => checkClaimAuthEntry(x, { contractId: CONTRACT, args })).toThrow(/not signed/);
    expect(() => checkClaimAuthEntry(x, { contractId: CONTRACT, args, allowUnsigned: true })).not.toThrow();
  });

  it("allowUnsigned still checks contract, function and arguments", () => {
    const x = unsigned().toXDR("base64");
    expect(() =>
      checkClaimAuthEntry(x, { contractId: CONTRACT, args: { ...args, chestId: 2n }, allowUnsigned: true }),
    ).toThrow(/arguments differ/);
  });

  it("rejects a signature that expires too far in the future", async () => {
    const x = unsigned().toXDR("base64");
    const far = await signClaimAuthEntry(x, kp, 1000 + AUTH_VALID_LEDGERS + 1, PASS);
    const ok = await signClaimAuthEntry(x, kp, 1000 + AUTH_VALID_LEDGERS, PASS);
    const o = { contractId: CONTRACT, args, currentLedger: 1000, maxExpirationLedger: 1000 + AUTH_VALID_LEDGERS };
    expect(() => checkClaimAuthEntry(far, o)).toThrow(/expires too late/);
    expect(() => checkClaimAuthEntry(ok, o)).not.toThrow();
  });
});

describe("claimChest input validation (no network)", () => {
  const base = { network: "testnet" as const, chestId: 1n, answer: "x", salt: 1n, wasm: "w", zkey: "z" };

  it("keeps UnknownKdfError (instanceof) for an unknown kdf", async () => {
    const err = await claimChest({ ...base, kdf: "bogus", recipientKeypair: Keypair.random() }).catch((e) => e);
    expect(err).toBeInstanceOf(UnknownKdfError);
    expect(err).not.toBeInstanceOf(ChestError);
  });

  it("wasm and zkey are optional (defaults come from the network)", async () => {
    const { wasm: _w, zkey: _z, ...noAssets } = base;
    const err = await claimChest({ ...noAssets, kdf: "bogus", recipientKeypair: Keypair.random() }).catch((e) => e);
    expect(err).toBeInstanceOf(UnknownKdfError); // got past typing and asset resolution
  });

  it("refuses both recipientKeypair and signer", async () => {
    const kp = Keypair.random();
    await expect(
      claimChest({ ...base, recipientKeypair: kp, signer: { address: kp.publicKey(), sign: async () => ({ signature: Buffer.alloc(64), publicKey: kp.publicKey() }) as never } }),
    ).rejects.toThrow(/either recipientKeypair or signer/);
  });
});
