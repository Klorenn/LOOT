import { createHash, webcrypto } from "node:crypto";

/**
 * Server-side WebAuthn assertion verification (WebCrypto only, no new dependency).
 * Spec: https://www.w3.org/TR/webauthn-3/#sctn-verifying-assertion
 *  - clientDataJSON: type "webauthn.get", challenge equals the one WE issued, origin is allowed, not cross-origin
 *  - authenticatorData: rpIdHash == sha256(rpId), UP flag set
 *  - signature (ECDSA P-256 / SHA-256) over authenticatorData || sha256(clientDataJSON), checked against the
 *    stored secp256r1 public key (65-byte uncompressed SEC1 point, the form the passkey wallet stores).
 * The signature counter is not checked: platform passkeys synced across devices report 0.
 */
export type AssertionResponse = {
  /** base64url */
  authenticatorData: string;
  /** base64url */
  clientDataJSON: string;
  /** base64url; DER (what authenticators return) or raw 64-byte r||s */
  signature: string;
};

export type VerifyReason =
  | "bad_input"
  | "bad_client_data"
  | "bad_type"
  | "bad_challenge"
  | "bad_origin"
  | "bad_rp_id"
  | "user_not_present"
  | "bad_signature";

export type VerifyResult = { ok: true; userVerified: boolean } | { ok: false; reason: VerifyReason };

const FLAG_UP = 0x01;
const FLAG_UV = 0x04;

const fromB64u = (s: string): Uint8Array => {
  if (typeof s !== "string" || !/^[A-Za-z0-9_-]*$/.test(s)) throw new Error("bad base64url");
  return new Uint8Array(Buffer.from(s, "base64url"));
};

/** ASN.1 DER ECDSA signature -> fixed 64-byte r||s (WebCrypto's P-1363 form). Throws on malformed input. */
export function derToP1363(der: Uint8Array): Uint8Array {
  let i = 0;
  if (der[i++] !== 0x30) throw new Error("bad der");
  let len = der[i++];
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n < 1 || n > 2) throw new Error("bad der");
    len = 0;
    for (let k = 0; k < n; k++) len = (len << 8) | der[i++];
  }
  if (i + len !== der.length) throw new Error("bad der");
  const out = new Uint8Array(64);
  for (let part = 0; part < 2; part++) {
    if (der[i++] !== 0x02) throw new Error("bad der");
    const l = der[i++];
    if (!(l > 0) || i + l > der.length) throw new Error("bad der");
    let v = der.slice(i, i + l);
    i += l;
    while (v.length > 32 && v[0] === 0) v = v.slice(1);
    if (v.length > 32) throw new Error("bad der");
    out.set(v, part * 32 + (32 - v.length));
  }
  if (i !== der.length) throw new Error("bad der");
  return out;
}

export async function verifyAssertion(i: {
  publicKey: Uint8Array;
  expectedChallenge: string;
  expectedOrigins: readonly string[];
  expectedRpId: string;
  response: AssertionResponse;
}): Promise<VerifyResult> {
  let authData: Uint8Array;
  let clientDataRaw: Uint8Array;
  let sigRaw: Uint8Array;
  try {
    authData = fromB64u(i.response.authenticatorData);
    clientDataRaw = fromB64u(i.response.clientDataJSON);
    const sig = fromB64u(i.response.signature);
    sigRaw = sig.length === 64 ? sig : derToP1363(sig);
  } catch {
    return { ok: false, reason: "bad_input" };
  }
  if (authData.length < 37 || i.publicKey.length !== 65 || i.publicKey[0] !== 0x04) return { ok: false, reason: "bad_input" };

  let client: { type?: unknown; challenge?: unknown; origin?: unknown; crossOrigin?: unknown };
  try {
    client = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(clientDataRaw));
  } catch {
    return { ok: false, reason: "bad_client_data" };
  }
  if (!client || typeof client !== "object") return { ok: false, reason: "bad_client_data" };
  if (client.type !== "webauthn.get") return { ok: false, reason: "bad_type" };
  if (client.challenge !== i.expectedChallenge) return { ok: false, reason: "bad_challenge" };
  if (typeof client.origin !== "string" || !i.expectedOrigins.includes(client.origin) || client.crossOrigin === true) {
    return { ok: false, reason: "bad_origin" };
  }

  const rpIdHash = createHash("sha256").update(i.expectedRpId).digest();
  if (!rpIdHash.equals(Buffer.from(authData.subarray(0, 32)))) return { ok: false, reason: "bad_rp_id" };
  const flags = authData[32];
  if (!(flags & FLAG_UP)) return { ok: false, reason: "user_not_present" };

  const signed = Buffer.concat([authData, createHash("sha256").update(clientDataRaw).digest()]);
  try {
    const key = await webcrypto.subtle.importKey("raw", i.publicKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const ok = await webcrypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, sigRaw, signed);
    if (!ok) return { ok: false, reason: "bad_signature" };
  } catch {
    return { ok: false, reason: "bad_input" };
  }
  return { ok: true, userVerified: !!(flags & FLAG_UV) };
}
