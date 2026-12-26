import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import { Keypair, StrKey } from "@stellar/stellar-sdk";

const conf = {
  IS_MAINNET: false,
  net: "testnet",
  NETWORK: { passphrase: "p" },
  CONTRACTS: { chest: "" },
  CREATE_VERSION: 2,
  REGISTRY_V2: { chest: StrKey.encodeContract(Buffer.alloc(32, 3)), verifier: StrKey.encodeContract(Buffer.alloc(32, 4)) },
  XLM_SAC: "SAC",
  ALLOWED_CHEST_IDS: null,
  CREATOR_ALLOWLIST: [],
};
const gate = vi.fn();
const readChest = vi.fn();
const wasmHash = vi.fn();
const quota = vi.fn();
const build = vi.fn();
const send = vi.fn();
const order: string[] = [];
let realAuth = true;
vi.mock("@/lib/persistent-limit", async (orig) => ({
  ...(await orig<typeof import("@/lib/persistent-limit")>()),
  chestClaimQuota: (...a: unknown[]) => quota(...a),
}));
vi.mock("@/lib/cfg", () => ({ cfg: async () => conf }));
vi.mock("@/lib/relay-gate", () => ({ relayGate: (...a: unknown[]) => gate(...a) }));
vi.mock("@/lib/inclusion-fee", () => ({ inclusionFee: async () => BigInt(100) }));
vi.mock("@/lib/chest-store", () => ({ getChestMeta: async () => null, reserveSetClaim: async () => ({ ok: true, release: async () => undefined }) }));
vi.mock("@/lib/rate-limit", () => ({ relayLimit: () => false }));
vi.mock("@/lib/relay-guard", () => ({ relayMaxFee: () => BigInt(1e9), relayerSecretFor: () => Keypair.random().secret() }));
vi.mock("@/lib/relay-limits", () => ({ decideSponsor: () => ({ ok: true }), relayerBalance: async () => BigInt(1e12), reserveFee: () => () => {} }));
vi.mock("@/lib/chain", () => ({ readChest: (...a: unknown[]) => readChest(...a) }));
vi.mock("@/lib/rpc", () => ({ withRpcUrl: (fn: (u: string) => unknown) => fn("http://rpc") }));
vi.mock("@/lib/claim-recipient", async (orig) => ({
  ...(await orig<typeof import("@/lib/claim-recipient")>()),
  contractWasmHash: (...a: unknown[]) => wasmHash(...a),
}));

const lease = vi.fn();
// `after` needs a request scope that a unit test does not have
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));
vi.mock("@/lib/relay-channels", () => ({ leaseSigner: (...a: unknown[]) => lease(...a) }));

const prepare = vi.fn();
vi.mock("@findloot/chest", async (orig) => {
  const real = await orig<typeof import("@findloot/chest")>();
  return {
    ...real,
    prepareClaimAuth: (...a: unknown[]) => prepare(...a),
    buildClaimTxWithAuth: (...a: unknown[]) => build(...a),
    sendAndWait: (...a: unknown[]) => send(...a),
    checkClaimAuthEntry: (...a: Parameters<typeof real.checkClaimAuthEntry>) => (realAuth ? real.checkClaimAuthEntry(...a) : ({ signed: true } as never)),
  };
});

import { POST } from "@/app/api/claim/route";
import { WALLET_WASM_HASH } from "@/lib/network";

const hex = (n: number) => "ab".repeat(n);
const V2_REF = 1_000_000_021;
const body = (over: Record<string, unknown> = {}) => ({
  chestId: V2_REF,
  recipient: Keypair.random().publicKey(),
  nullifierHex: hex(32),
  proof: { a: hex(64), b: hex(128), c: hex(64) },
  phase: "prepare",
  ...over,
});
const req = (b: unknown) => new Request("http://x/api/claim", { method: "POST", body: JSON.stringify(b) }) as never;

describe("/api/claim v2 flow guards", () => {
  beforeEach(() => {
    conf.IS_MAINNET = false;
    gate.mockReset().mockResolvedValue({ ok: false, res: NextResponse.json({ code: "rate_limited" }, { status: 429 }) });
    readChest.mockReset().mockResolvedValue({ token: "SAC", creator: "G", prize: BigInt(1e7) });
    quota.mockReset().mockResolvedValue({ ok: true, release: async () => undefined });
    realAuth = true;
    order.length = 0;
    build.mockReset().mockImplementation(async () => {
      order.push("simulate");
      return { tx: { sign: () => undefined }, resourceFee: BigInt(1000) };
    });
    send.mockReset().mockImplementation(async () => {
      order.push("send");
      return { hash: "H", ledger: 1 };
    });
    wasmHash.mockReset();
    // default: no channels configured, the relayer account signs (leaseSigner hands its secret back)
    lease.mockReset().mockImplementation(async (i: { relayerSecret: string }) => ({ ok: true, secret: i.relayerSecret, channel: false, release: async () => undefined }));
  });

  describe("testnet v2 channel accounts", () => {
    const open = () => gate.mockResolvedValue({ ok: true, release: async () => undefined });
    const signed = () => req(body({ phase: undefined, signedAuthEntry: "AAAA" }));

    it("the leased channel is the transaction source and the lease is released once the claim lands", async () => {
      realAuth = false;
      open();
      const channel = Keypair.random();
      const release = vi.fn(async () => undefined);
      lease.mockResolvedValue({ ok: true, secret: channel.secret(), channel: true, release });
      const signers: string[] = [];
      build.mockImplementation(async (_s: unknown, o: { source: string }) => {
        signers.push(o.source);
        return { tx: { sign: (k: Keypair) => signers.push(k.publicKey()) }, resourceFee: BigInt(1000) };
      });
      const res = await POST(signed());
      expect(res.status).toBe(200);
      expect(signers).toEqual([channel.publicKey(), channel.publicKey()]);
      expect(release).toHaveBeenCalledTimes(1);
    });

    it("every channel in flight: 503 relayer_busy, nothing is simulated or sent", async () => {
      realAuth = false;
      open();
      lease.mockResolvedValue({ ok: false });
      const res = await POST(signed());
      expect(res.status).toBe(503);
      expect((await res.json()).code).toBe("relayer_busy");
      expect(res.headers.get("retry-after")).toBe("2");
      expect(order).toEqual([]);
    });

    it("an ambiguous submit failure keeps the lease (the transaction may still land); a contract error frees it", async () => {
      realAuth = false;
      open();
      const release = vi.fn(async () => undefined);
      lease.mockResolvedValue({ ok: true, secret: Keypair.random().secret(), channel: true, release });
      send.mockRejectedValueOnce(new Error("socket hang up"));
      expect((await POST(signed())).status).toBe(500);
      expect(release).not.toHaveBeenCalled();
      send.mockRejectedValueOnce(new Error("HostError: Error(Contract, #5)"));
      expect((await POST(signed())).status).toBe(500);
      expect(release).toHaveBeenCalledTimes(1);
    });

    it("prepare does not lease a channel", async () => {
      open();
      prepare.mockResolvedValue({ authEntry: "x" });
      await POST(req(body()));
      expect(lease).not.toHaveBeenCalled();
    });
  });

  it("mainnet without open v2 (verifier id missing): phase/signedAuthEntry are refused before the gate and before any RPC", async () => {
    conf.IS_MAINNET = true;
    const v2 = conf.REGISTRY_V2.verifier;
    conf.REGISTRY_V2.verifier = "";
    try {
      expect((await POST(req(body()))).status).toBe(400);
      expect((await POST(req(body({ phase: undefined, signedAuthEntry: "AAAA" })))).status).toBe(400);
      expect(gate).not.toHaveBeenCalled();
      expect(readChest).not.toHaveBeenCalled();
    } finally {
      conf.REGISTRY_V2.verifier = v2;
    }
  });

  it("mainnet with registry v2 configured: a v2 prepare goes through the persistent gate (relay limits on)", async () => {
    conf.IS_MAINNET = true;
    expect((await POST(req(body()))).status).toBe(429);
    expect(gate).toHaveBeenCalled();
  });

  describe("mainnet open v2: sponsorship rules", () => {
    const ok = { ok: true, release: async () => undefined };
    beforeEach(() => {
      conf.IS_MAINNET = true;
      gate.mockResolvedValue(ok);
      prepare.mockReset();
      prepare.mockResolvedValue({ authEntry: "AAAA", latestLedger: 1, validUntilLedger: 61 });
    });

    it("a v1 chest is still refused by the allow-list (full path, gate and chest read happen)", async () => {
      const r = await POST(req(body({ chestId: 5, phase: undefined })));
      expect(r.status).toBe(403);
      expect((await r.json()).error).toMatch(/not enabled/);
      expect(gate).toHaveBeenCalled();
      expect(readChest).toHaveBeenCalledWith(5);
    });

    it("a v2 chest is allowed through the full path up to the wallet-signature step", async () => {
      const r = await POST(req(body()));
      expect(r.status).toBe(200);
      expect((await r.json()).authEntry).toBe("AAAA");
      expect(readChest).toHaveBeenCalledWith(V2_REF);
    });

    it("a v2 chest paying less than 0.1 XLM per claim is not sponsored (prize read from the chain)", async () => {
      readChest.mockResolvedValue({ token: "SAC", creator: "G", prize: BigInt(1e6) - BigInt(1) });
      const r = await POST(req(body()));
      expect(r.status).toBe(403);
      expect((await r.json()).code).toBe("prize_too_small");
      expect(prepare).not.toHaveBeenCalled();
    });

    it("exactly 0.1 XLM per claim is sponsored; the minimum is env-configurable", async () => {
      readChest.mockResolvedValue({ token: "SAC", creator: "G", prize: BigInt(1e6) });
      expect((await POST(req(body()))).status).toBe(200);
      process.env.MIN_SPONSORED_PRIZE_XLM_MAINNET = "0.5";
      try {
        expect((await POST(req(body()))).status).toBe(403);
      } finally {
        delete process.env.MIN_SPONSORED_PRIZE_XLM_MAINNET;
      }
    });

    it("testnet does not apply the minimum prize", async () => {
      conf.IS_MAINNET = false;
      readChest.mockResolvedValue({ token: "SAC", creator: "G", prize: BigInt(1) });
      expect((await POST(req(body()))).status).toBe(200);
    });

    const signed = () => req(body({ phase: undefined, signedAuthEntry: "AAAA" }));
    const grantQuota = (release = vi.fn(async () => undefined)) => {
      quota.mockImplementation(async () => {
        order.push("quota");
        return { ok: true, release };
      });
      return release;
    };

    it("prepare and a structurally bad wallet signature never touch the quota", async () => {
      expect((await POST(req(body()))).status).toBe(200);
      expect((await POST(signed())).status).toBe(400);
      expect(quota).not.toHaveBeenCalled();
    });

    it("a junk claim (the simulation fails) never burns the quota", async () => {
      realAuth = false;
      build.mockRejectedValue(new Error("HostError: Error(Contract, #6)"));
      expect((await POST(signed())).status).toBe(500);
      expect(quota).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
    });

    it("the quota is taken AFTER the simulation and BEFORE the submit, and kept when the claim lands", async () => {
      realAuth = false;
      const release = grantQuota();
      expect((await POST(signed())).status).toBe(200);
      expect(order).toEqual(["simulate", "quota", "send"]);
      expect(quota).toHaveBeenCalledWith(expect.objectContaining({ net: conf.net, ref: V2_REF }));
      expect(release).not.toHaveBeenCalled();
    });

    it("a spent quota refuses with 429 after the simulation and nothing is sent", async () => {
      realAuth = false;
      quota.mockResolvedValue({ ok: false, reason: "chest_quota" });
      const r = await POST(signed());
      expect(r.status).toBe(429);
      expect((await r.json()).code).toBe("chest_claim_quota");
      expect(send).not.toHaveBeenCalled();
    });

    it("the quota is released when the submit fails definitively (contract error)", async () => {
      realAuth = false;
      const release = grantQuota();
      send.mockRejectedValue(new Error("HostError: Error(Contract, #5)"));
      expect((await POST(signed())).status).toBe(500);
      expect(release).toHaveBeenCalledTimes(1);
    });

    it("TRY_AGAIN then the bumped attempt hits the fee cap: 503 and both the quota slot and the gate are released", async () => {
      realAuth = false;
      const release = grantQuota();
      const gateRelease = vi.fn(async () => undefined);
      gate.mockResolvedValue({ ok: true, release: gateRelease });
      build.mockReset();
      build.mockResolvedValueOnce({ tx: { sign: () => undefined }, resourceFee: BigInt(1000) });
      build.mockResolvedValueOnce({ tx: { sign: () => undefined }, resourceFee: BigInt(2e9) }); // above the 1e9 cap
      send.mockRejectedValueOnce(new Error("TRY_AGAIN_LATER"));
      const r = await POST(signed());
      expect(r.status).toBe(503);
      expect(release).toHaveBeenCalledTimes(1);
      expect(gateRelease).toHaveBeenCalledTimes(1);
    });

    it("quota store down: fails closed with 503", async () => {
      realAuth = false;
      quota.mockResolvedValue({ ok: false, reason: "unavailable" });
      expect((await POST(signed())).status).toBe(503);
      expect(send).not.toHaveBeenCalled();
    });
  });

  it("testnet v1 chest: phase is refused before the gate and before any RPC", async () => {
    expect((await POST(req(body({ chestId: 5 })))).status).toBe(400);
    expect(gate).not.toHaveBeenCalled();
    expect(readChest).not.toHaveBeenCalled();
  });

  it("testnet v2 prepare goes through the persistent gate", async () => {
    expect((await POST(req(body()))).status).toBe(429);
    expect(gate).toHaveBeenCalledTimes(1);
    expect(readChest).not.toHaveBeenCalled();
  });

  it("testnet v2: a C recipient that is not the passkey wallet wasm is not sponsored", async () => {
    gate.mockResolvedValue({ ok: true, release: async () => undefined });
    wasmHash.mockResolvedValue("00".repeat(32));
    const r = await POST(req(body({ recipient: StrKey.encodeContract(Buffer.alloc(32, 9)) })));
    expect(r.status).toBe(403);
    expect((await r.json()).code).toBe("recipient_not_supported");
    // unknown contract (RPC says nothing) is refused too
    wasmHash.mockResolvedValue(null);
    expect((await POST(req(body({ recipient: StrKey.encodeContract(Buffer.alloc(32, 8)) })))).status).toBe(403);
  });

  it("testnet v2: the passkey wallet wasm passes the recipient check", async () => {
    gate.mockResolvedValue({ ok: true, release: async () => undefined });
    wasmHash.mockResolvedValue(WALLET_WASM_HASH);
    prepare.mockResolvedValue({ authEntry: "AAAA", latestLedger: 1, validUntilLedger: 61 });
    const r = await POST(req(body({ recipient: StrKey.encodeContract(Buffer.alloc(32, 7)) })));
    expect(r.status).toBe(200);
    expect((await r.json()).authEntry).toBe("AAAA");
    expect(wasmHash).toHaveBeenCalledTimes(1);
  });
});
