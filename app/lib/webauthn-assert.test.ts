import { createHash, webcrypto } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { derToP1363, verifyAssertion } from "./webauthn-assert";

const subtle = webcrypto.subtle;
const b64u = (b: Uint8Array | Buffer) => Buffer.from(b).toString("base64url");
const RP_ID = "findloot.xyz";
const ORIGIN = "https://www.findloot.xyz";
const CHALLENGE = b64u(Buffer.alloc(56, 7));

let keys: CryptoKeyPair;
let pub65: Uint8Array;

/** P1363 (r||s) -> DER, as authenticators return it. */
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

async function assertion(o: { flags?: number; rpId?: string; origin?: string; type?: string; challenge?: string; key?: CryptoKeyPair } = {}) {
  const rpIdHash = createHash("sha256").update(o.rpId ?? RP_ID).digest();
  const authData = Buffer.concat([rpIdHash, Buffer.from([o.flags ?? 0x01]), Buffer.from([0, 0, 0, 1])]);
  const clientData = Buffer.from(
    JSON.stringify({ type: o.type ?? "webauthn.get", challenge: o.challenge ?? CHALLENGE, origin: o.origin ?? ORIGIN, crossOrigin: false }),
  );
  const signed = Buffer.concat([authData, createHash("sha256").update(clientData).digest()]);
  const sig = new Uint8Array(await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, (o.key ?? keys).privateKey, signed));
  return { authenticatorData: b64u(authData), clientDataJSON: b64u(clientData), signature: b64u(p1363ToDer(sig)) };
}

const base = () => ({ publicKey: pub65, expectedChallenge: CHALLENGE, expectedOrigins: [ORIGIN], expectedRpId: RP_ID });

beforeAll(async () => {
  keys = (await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  pub65 = new Uint8Array(await subtle.exportKey("raw", keys.publicKey));
});

describe("verifyAssertion", () => {
  it("accepts a valid assertion (DER signature, UP set)", async () => {
    const r = await verifyAssertion({ ...base(), response: await assertion() });
    expect(r).toEqual({ ok: true, userVerified: false });
  });

  it("reports the UV flag when set", async () => {
    const r = await verifyAssertion({ ...base(), response: await assertion({ flags: 0x01 | 0x04 }) });
    expect(r).toEqual({ ok: true, userVerified: true });
  });

  it("accepts a raw 64-byte (r||s) signature too", async () => {
    const a = await assertion();
    const der = Buffer.from(a.signature, "base64url");
    const raw = derToP1363(new Uint8Array(der));
    expect(raw.length).toBe(64);
    const r = await verifyAssertion({ ...base(), response: { ...a, signature: b64u(raw) } });
    expect(r.ok).toBe(true);
  });

  it("rejects a signature by another key", async () => {
    const other = (await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const r = await verifyAssertion({ ...base(), response: await assertion({ key: other }) });
    expect(r).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("rejects a tampered authenticatorData", async () => {
    const a = await assertion();
    const ad = Buffer.from(a.authenticatorData, "base64url");
    ad[36] ^= 0xff; // counter byte, flags stay valid
    const r = await verifyAssertion({ ...base(), response: { ...a, authenticatorData: b64u(ad) } });
    expect(r).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("rejects a wrong challenge", async () => {
    const r = await verifyAssertion({ ...base(), response: await assertion({ challenge: b64u(Buffer.alloc(56, 9)) }) });
    expect(r).toEqual({ ok: false, reason: "bad_challenge" });
  });

  it("rejects a wrong origin", async () => {
    const r = await verifyAssertion({ ...base(), response: await assertion({ origin: "https://evil.example" }) });
    expect(r).toEqual({ ok: false, reason: "bad_origin" });
  });

  it("rejects a wrong rpId hash", async () => {
    const r = await verifyAssertion({ ...base(), response: await assertion({ rpId: "evil.example" }) });
    expect(r).toEqual({ ok: false, reason: "bad_rp_id" });
  });

  it("rejects a wrong ceremony type", async () => {
    const r = await verifyAssertion({ ...base(), response: await assertion({ type: "webauthn.create" }) });
    expect(r).toEqual({ ok: false, reason: "bad_type" });
  });

  it("rejects when the user-present flag is clear", async () => {
    const r = await verifyAssertion({ ...base(), response: await assertion({ flags: 0x04 }) });
    expect(r).toEqual({ ok: false, reason: "user_not_present" });
  });

  it("rejects garbage input without throwing", async () => {
    const r = await verifyAssertion({ ...base(), response: { authenticatorData: "!!", clientDataJSON: "x", signature: "" } });
    expect(r.ok).toBe(false);
    const bad = await verifyAssertion({ ...base(), publicKey: new Uint8Array(10), response: await assertion() });
    expect(bad.ok).toBe(false);
  });
});
