import { createHash, webcrypto } from "node:crypto";
import { StrKey, xdr } from "@stellar/stellar-sdk";
import { PasskeyClient } from "passkey-kit";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const conf = { net: "testnet", IS_MAINNET: false };
vi.mock("@/lib/cfg", () => ({ cfg: async () => conf }));

import type { MarkerStore } from "./persistent-limit";
import {
  CHALLENGE_TTL_MS,
  OrganizerAuthNotConfigured,
  SESSION_COOKIE,
  SESSION_TTL_MS,
  consumeChallenge,
  expectedRp,
  issueChallenge,
  lookupSecp256r1Signer,
  readSecret,
  requireOrganizer,
  sessionCookieOptions,
  signIn,
  signSession,
  verifySession,
} from "./organizer-auth";

const subtle = webcrypto.subtle;
const b64u = (b: Uint8Array | Buffer) => Buffer.from(b).toString("base64url");
const SECRET = "x".repeat(40);
const RP_ID = "findloot.xyz";
const ORIGIN = "https://www.findloot.xyz";
const CONTRACT = StrKey.encodeContract(Buffer.alloc(32, 3));
const KEY_ID = b64u(Buffer.alloc(32, 9));
const T0 = Date.UTC(2026, 11, 6, 12, 0, 0);

function memMarkers(): MarkerStore & { fail?: boolean } {
  const m = new Set<string>();
  const s: MarkerStore & { fail?: boolean } = {
    async add(k) {
      if (s.fail) throw new Error("down");
      m.add(k);
      return k;
    },
    async count(prefix, upTo) {
      return Math.min([...m].filter((k) => k.startsWith(prefix)).length, upTo);
    },
    async remove(h) {
      m.delete(h);
    },
  };
  return s;
}

let keys: CryptoKeyPair;
let pub65: Uint8Array;

function p1363ToDer(sig: Uint8Array): Uint8Array {
  const enc = (n: Uint8Array) => {
    let i = 0;
    while (i < n.length - 1 && n[i] === 0) i++;
    let v = n.slice(i);
    if (v[0] & 0x80) v = Buffer.concat([Buffer.from([0]), v]);
    return Buffer.concat([Buffer.from([0x02, v.length]), v]);
  };
  const r = enc(sig.slice(0, 32));
  const s = enc(sig.slice(32));
  return Buffer.concat([Buffer.from([0x30, r.length + s.length]), r, s]);
}

async function respond(challenge: string, o: { origin?: string; key?: CryptoKeyPair } = {}) {
  const authData = Buffer.concat([createHash("sha256").update(RP_ID).digest(), Buffer.from([0x01]), Buffer.from([0, 0, 0, 1])]);
  const clientData = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge, origin: o.origin ?? ORIGIN }));
  const signed = Buffer.concat([authData, createHash("sha256").update(clientData).digest()]);
  const sig = new Uint8Array(await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, (o.key ?? keys).privateKey, signed));
  return { authenticatorData: b64u(authData), clientDataJSON: b64u(clientData), signature: b64u(p1363ToDer(sig)) };
}

const lookupOk = async (contractId: string, keyId: string) => (contractId === CONTRACT && keyId === KEY_ID ? pub65 : null);

const deps = (over: Record<string, unknown> = {}) => ({
  secret: SECRET,
  store: memMarkers(),
  lookup: lookupOk,
  expectedOrigins: [ORIGIN],
  expectedRpId: RP_ID,
  now: T0,
  ...over,
});

beforeAll(async () => {
  keys = (await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  pub65 = new Uint8Array(await subtle.exportKey("raw", keys.publicKey));
});

beforeEach(() => {
  conf.net = "testnet";
  conf.IS_MAINNET = false;
});

describe("readSecret (fail closed)", () => {
  it("throws when missing, blank or too short", () => {
    for (const env of [{}, { ORGANIZER_SESSION_SECRET: "" }, { ORGANIZER_SESSION_SECRET: "short" }]) {
      expect(() => readSecret(env)).toThrow(OrganizerAuthNotConfigured);
    }
  });
  it("accepts a 32+ char secret", () => {
    expect(readSecret({ ORGANIZER_SESSION_SECRET: SECRET }).length).toBeGreaterThanOrEqual(32);
  });
});

describe("challenge", () => {
  it("is valid once, then replayed is rejected", async () => {
    const store = memMarkers();
    const c = issueChallenge({ secret: SECRET, now: T0 });
    expect(await consumeChallenge({ secret: SECRET, challenge: c, store, now: T0 + 1000 })).toEqual({ ok: true });
    expect(await consumeChallenge({ secret: SECRET, challenge: c, store, now: T0 + 2000 })).toEqual({ ok: false, reason: "replayed" });
  });
  it("burns through an atomic first-writer-wins marker when the store has one", async () => {
    const written = new Set<string>();
    const addOnce = vi.fn(async (k: string) => {
      if (written.has(k)) return false;
      written.add(k);
      return true;
    });
    const store = { ...memMarkers(), addOnce };
    const c = issueChallenge({ secret: SECRET, now: T0 });
    const rs = await Promise.all([
      consumeChallenge({ secret: SECRET, challenge: c, store, now: T0 }),
      consumeChallenge({ secret: SECRET, challenge: c, store, now: T0 }),
    ]);
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
    expect(rs.find((r) => !r.ok)).toEqual({ ok: false, reason: "replayed" });
    expect(addOnce).toHaveBeenCalledTimes(2);
    expect(new Set(addOnce.mock.calls.map((c) => c[0])).size).toBe(1); // same fixed key
  });
  it("addOnce errors fail closed", async () => {
    const store = { ...memMarkers(), addOnce: async () => { throw new Error("down"); } };
    const c = issueChallenge({ secret: SECRET, now: T0 });
    expect(await consumeChallenge({ secret: SECRET, challenge: c, store, now: T0 })).toEqual({ ok: false, reason: "unavailable" });
  });
  it("is unique per issue", () => {
    expect(issueChallenge({ secret: SECRET, now: T0 })).not.toBe(issueChallenge({ secret: SECRET, now: T0 }));
  });
  it("expires after the TTL (boundary)", async () => {
    const c = issueChallenge({ secret: SECRET, now: T0 });
    expect(await consumeChallenge({ secret: SECRET, challenge: c, store: memMarkers(), now: T0 + CHALLENGE_TTL_MS })).toEqual({ ok: true });
    expect(await consumeChallenge({ secret: SECRET, challenge: c, store: memMarkers(), now: T0 + CHALLENGE_TTL_MS + 1 })).toEqual({
      ok: false,
      reason: "expired",
    });
  });
  it("rejects a forged / tampered challenge", async () => {
    const c = Buffer.from(issueChallenge({ secret: SECRET, now: T0 }), "base64url");
    c[3] ^= 1;
    expect(await consumeChallenge({ secret: SECRET, challenge: b64u(c), store: memMarkers(), now: T0 })).toEqual({ ok: false, reason: "invalid" });
    expect(await consumeChallenge({ secret: SECRET, challenge: "AAAA", store: memMarkers(), now: T0 })).toEqual({ ok: false, reason: "invalid" });
    const other = issueChallenge({ secret: "y".repeat(40), now: T0 });
    expect(await consumeChallenge({ secret: SECRET, challenge: other, store: memMarkers(), now: T0 })).toEqual({ ok: false, reason: "invalid" });
  });
  it("fails closed when the store is down", async () => {
    const store = memMarkers();
    store.fail = true;
    const c = issueChallenge({ secret: SECRET, now: T0 });
    expect(await consumeChallenge({ secret: SECRET, challenge: c, store, now: T0 })).toEqual({ ok: false, reason: "unavailable" });
  });
});

describe("session token", () => {
  it("round-trips", () => {
    const t = signSession({ secret: SECRET, organizer: CONTRACT, keyId: KEY_ID, now: T0 });
    expect(verifySession({ secret: SECRET, token: t, now: T0 + 1000 })).toMatchObject({ organizer: CONTRACT, keyId: KEY_ID });
  });
  it("rejects a tampered payload or signature", () => {
    const t = signSession({ secret: SECRET, organizer: CONTRACT, keyId: KEY_ID, now: T0 });
    const [p, s] = t.split(".");
    const forged = { ...JSON.parse(Buffer.from(p, "base64url").toString()), sub: StrKey.encodeContract(Buffer.alloc(32, 4)) };
    expect(verifySession({ secret: SECRET, token: `${b64u(Buffer.from(JSON.stringify(forged)))}.${s}`, now: T0 })).toBeNull();
    expect(verifySession({ secret: SECRET, token: `${p}.${s.slice(0, -2)}AA`, now: T0 })).toBeNull();
    expect(verifySession({ secret: SECRET, token: "garbage", now: T0 })).toBeNull();
    expect(verifySession({ secret: SECRET, token: "", now: T0 })).toBeNull();
  });
  it("rejects a token signed with another secret", () => {
    const t = signSession({ secret: "y".repeat(40), organizer: CONTRACT, keyId: KEY_ID, now: T0 });
    expect(verifySession({ secret: SECRET, token: t, now: T0 })).toBeNull();
  });
  it("expires", () => {
    const t = signSession({ secret: SECRET, organizer: CONTRACT, keyId: KEY_ID, now: T0 });
    expect(verifySession({ secret: SECRET, token: t, now: T0 + SESSION_TTL_MS })).not.toBeNull();
    expect(verifySession({ secret: SECRET, token: t, now: T0 + SESSION_TTL_MS + 1 })).toBeNull();
  });
  it("cookie is httpOnly, Secure, SameSite=Strict", () => {
    expect(sessionCookieOptions()).toMatchObject({ httpOnly: true, secure: true, sameSite: "strict", path: "/" });
    expect(sessionCookieOptions().maxAge).toBe(SESSION_TTL_MS / 1000);
  });
});

describe("signIn", () => {
  const body = async (challenge: string, o: { origin?: string; key?: CryptoKeyPair } = {}) => ({
    contractId: CONTRACT,
    keyId: KEY_ID,
    challenge,
    response: await respond(challenge, o),
  });

  it("issues a session for a valid assertion by an on-chain signer", async () => {
    const d = deps();
    const c = issueChallenge({ secret: SECRET, now: T0 });
    const r = await signIn({ ...d, body: await body(c) });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.organizer).toBe(CONTRACT);
    expect(verifySession({ secret: SECRET, token: r.token, now: T0 })).toMatchObject({ organizer: CONTRACT });
  });

  it("a challenge cannot be reused (replay)", async () => {
    const d = deps();
    const c = issueChallenge({ secret: SECRET, now: T0 });
    const b = await body(c);
    expect((await signIn({ ...d, body: b })).ok).toBe(true);
    expect(await signIn({ ...d, body: b })).toEqual({ ok: false, reason: "replayed" });
  });

  it("rejects an expired challenge", async () => {
    const c = issueChallenge({ secret: SECRET, now: T0 });
    const r = await signIn({ ...deps({ now: T0 + CHALLENGE_TTL_MS + 5 }), body: await body(c) });
    expect(r).toEqual({ ok: false, reason: "expired" });
  });

  it("rejects a bad signature (key not on the wallet)", async () => {
    const other = (await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const c = issueChallenge({ secret: SECRET, now: T0 });
    expect(await signIn({ ...deps(), body: await body(c, { key: other }) })).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("rejects a wrong origin", async () => {
    const c = issueChallenge({ secret: SECRET, now: T0 });
    expect(await signIn({ ...deps(), body: await body(c, { origin: "https://evil.example" }) })).toEqual({ ok: false, reason: "bad_origin" });
  });

  it("rejects a wrong rpId", async () => {
    const c = issueChallenge({ secret: SECRET, now: T0 });
    const r = await signIn({ ...deps({ expectedRpId: "evil.example" }), body: await body(c) });
    expect(r).toEqual({ ok: false, reason: "bad_rp_id" });
  });

  it("rejects a passkey that is not a signer of the claimed wallet", async () => {
    const c = issueChallenge({ secret: SECRET, now: T0 });
    const b = { ...(await body(c)), contractId: StrKey.encodeContract(Buffer.alloc(32, 5)) };
    expect(await signIn({ ...deps(), body: b })).toEqual({ ok: false, reason: "unknown_signer" });
  });

  it("rejects a malformed contract id or key id before any lookup", async () => {
    const lookup = vi.fn(lookupOk);
    const c = issueChallenge({ secret: SECRET, now: T0 });
    const b = await body(c);
    expect(await signIn({ ...deps({ lookup }), body: { ...b, contractId: "GABC" } })).toEqual({ ok: false, reason: "bad_request" });
    expect(await signIn({ ...deps({ lookup }), body: { ...b, keyId: "not base64url!" } })).toEqual({ ok: false, reason: "bad_request" });
    expect(lookup).not.toHaveBeenCalled();
  });

  it("an RPC failure during the signer lookup is reported as unavailable, not as a bad login", async () => {
    const c = issueChallenge({ secret: SECRET, now: T0 });
    const lookup = async () => {
      throw new Error("rpc down");
    };
    expect(await signIn({ ...deps({ lookup }), body: await body(c) })).toEqual({ ok: false, reason: "unavailable" });
  });
});

describe("lookupSecp256r1Signer (on-chain signer, via passkey-kit spec)", () => {
  const spec = new PasskeyClient({ contractId: CONTRACT, rpcUrl: "https://rpc.invalid", networkPassphrase: "Test SDF Network ; September 2015" }).spec;
  const signerVal = (publicKey: Uint8Array, o: { exp?: bigint; limited?: boolean } = {}) =>
    spec.nativeToScVal(
      {
        tag: "Secp256r1",
        values: [Buffer.from(publicKey), [o.exp], [o.limited ? new Map([[CONTRACT, undefined]]) : undefined]],
      },
      xdr.ScSpecTypeDef.scSpecTypeUdt(new xdr.ScSpecTypeUdt({ name: "SignerVal" })),
    );
  const rpcWith = (
    byDurability: { temporary?: xdr.ScVal; persistent?: xdr.ScVal },
    o: { latestLedger?: number; liveUntil?: number; closeTime?: string } = {},
  ) => {
    const calls: string[] = [];
    return {
      calls,
      getLatestLedger: async () => ({ sequence: o.latestLedger ?? 100, closeTime: o.closeTime ?? String(Math.floor(T0 / 1000)) }),
      getLedgerEntries: async (k: xdr.LedgerKey) => {
        const d = k.contractData().durability().name;
        calls.push(d);
        const v = d === "temporary" ? byDurability.temporary : byDurability.persistent;
        return {
          latestLedger: o.latestLedger ?? 100,
          entries: v ? [{ liveUntilLedgerSeq: o.liveUntil, val: { contractData: () => ({ val: () => v }) } }] : [],
        };
      },
    };
  };

  it("accepts a signer whose expiration is in the future", async () => {
    const rpc = rpcWith({ persistent: signerVal(pub65, { exp: BigInt(Math.floor(T0 / 1000) + 60) }) });
    expect(await lookupSecp256r1Signer(rpc as never, spec, CONTRACT, KEY_ID)).not.toBeNull();
  });
  it("rejects an expired signer (latest ledger close time past the expiration)", async () => {
    const rpc = rpcWith({ persistent: signerVal(pub65, { exp: BigInt(Math.floor(T0 / 1000) - 1) }) });
    expect(await lookupSecp256r1Signer(rpc as never, spec, CONTRACT, KEY_ID)).toBeNull();
  });
  it("rejects a signer that carries limits (not a full-power key)", async () => {
    const rpc = rpcWith({ persistent: signerVal(pub65, { limited: true }) });
    expect(await lookupSecp256r1Signer(rpc as never, spec, CONTRACT, KEY_ID)).toBeNull();
  });
  it("ignores a temporary entry whose TTL already lapsed (liveUntil < latest ledger)", async () => {
    const lapsed = rpcWith({ temporary: signerVal(pub65) }, { latestLedger: 100, liveUntil: 99 });
    expect(await lookupSecp256r1Signer(lapsed as never, spec, CONTRACT, KEY_ID)).toBeNull();
    const live = rpcWith({ temporary: signerVal(pub65) }, { latestLedger: 100, liveUntil: 100 });
    expect(await lookupSecp256r1Signer(live as never, spec, CONTRACT, KEY_ID)).not.toBeNull();
  });

  it("returns the 65-byte public key of a persistent signer", async () => {
    const rpc = rpcWith({ persistent: signerVal(pub65) });
    const pk = await lookupSecp256r1Signer(rpc as never, spec, CONTRACT, KEY_ID);
    expect(pk && Buffer.from(pk).equals(Buffer.from(pub65))).toBe(true);
    expect(rpc.calls).toEqual(["temporary", "persistent"]);
  });
  it("returns null when the signer is absent in both durabilities", async () => {
    expect(await lookupSecp256r1Signer(rpcWith({}) as never, spec, CONTRACT, KEY_ID)).toBeNull();
  });
  it("propagates transport errors instead of reporting not-found", async () => {
    const rpc = {
      getLedgerEntries: async () => {
        throw new Error("503");
      },
    };
    await expect(lookupSecp256r1Signer(rpc as never, spec, CONTRACT, KEY_ID)).rejects.toThrow("503");
  });
});

describe("requireOrganizer", () => {
  const reqWith = (cookie?: string) => ({ headers: new Headers(cookie ? { cookie } : {}) }) as never;
  const tok = () => signSession({ secret: SECRET, organizer: CONTRACT, keyId: KEY_ID, now: Date.now() });

  beforeEach(() => {
    process.env.ORGANIZER_SESSION_SECRET = SECRET;
  });

  it("returns the organizer for a valid session cookie", async () => {
    const r = await requireOrganizer(reqWith(`other=1; ${SESSION_COOKIE}=${tok()}`));
    expect("organizer" in r && r.organizer).toBe(CONTRACT);
  });
  it("401 without a cookie", async () => {
    const r = await requireOrganizer(reqWith());
    expect("status" in r && r.status).toBe(401);
  });
  it("401 for a tampered cookie", async () => {
    const t = tok();
    const r = await requireOrganizer(reqWith(`${SESSION_COOKIE}=${t.slice(0, -3)}AAA`));
    expect("status" in r && r.status).toBe(401);
  });
  it("fails closed (503) when the secret is missing", async () => {
    const t = tok();
    delete process.env.ORGANIZER_SESSION_SECRET;
    const r = await requireOrganizer(reqWith(`${SESSION_COOKIE}=${t}`));
    expect("status" in r && r.status).toBe(503);
  });
  it("does not touch the chain by default", async () => {
    const lookup = vi.fn(lookupOk);
    await requireOrganizer(reqWith(`${SESSION_COOKIE}=${tok()}`), { lookup });
    expect(lookup).not.toHaveBeenCalled();
  });
  it("recheckSigner: passes while the signer is still live", async () => {
    const lookup = vi.fn(lookupOk);
    const r = await requireOrganizer(reqWith(`${SESSION_COOKIE}=${tok()}`), { recheckSigner: true, lookup });
    expect("organizer" in r && r.organizer).toBe(CONTRACT);
    expect(lookup).toHaveBeenCalledWith(CONTRACT, KEY_ID);
  });
  it("recheckSigner: 401 once the signer was removed, expired or limited", async () => {
    const r = await requireOrganizer(reqWith(`${SESSION_COOKIE}=${tok()}`), { recheckSigner: true, lookup: async () => null });
    expect("status" in r && r.status).toBe(401);
  });
  it("recheckSigner: 503 when the chain cannot be read (never trusts a stale session)", async () => {
    const lookup = async () => {
      throw new Error("rpc down");
    };
    const r = await requireOrganizer(reqWith(`${SESSION_COOKIE}=${tok()}`), { recheckSigner: true, lookup });
    expect("status" in r && r.status).toBe(503);
  });
  it("404 on mainnet, even with a valid cookie", async () => {
    conf.net = "mainnet";
    conf.IS_MAINNET = true;
    const r = await requireOrganizer(reqWith(`${SESSION_COOKIE}=${tok()}`));
    expect("status" in r && r.status).toBe(404);
  });
});

describe("organizer relying party", () => {
  it("allows the production CI server on loopback only when opted in", () => {
    const local = new URL("http://localhost:3123");
    expect(expectedRp(local, { NODE_ENV: "production", ORGANIZER_ALLOW_LOOPBACK: "1" }))
      .toEqual({ origins: [local.origin], rpId: "localhost" });
    expect(expectedRp(local, { NODE_ENV: "production" }).origins).not.toContain(local.origin);
    const preview = new URL("https://preview.example");
    expect(expectedRp(preview, { NODE_ENV: "production", ORGANIZER_ALLOW_LOOPBACK: "1" }).origins)
      .not.toContain(preview.origin);
  });
});
