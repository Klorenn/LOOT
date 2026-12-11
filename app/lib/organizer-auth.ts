import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { Address, StrKey, xdr } from "@stellar/stellar-sdk";
import { Durability, type Server } from "@stellar/stellar-sdk/rpc";
import type { contract } from "@stellar/stellar-sdk";
import { PasskeyClient } from "passkey-kit";
import { cfg } from "./cfg";
import { eventModeGate } from "./event-mode";
import { recordHit, type MarkerStore } from "./persistent-limit";
import { withRpc } from "./rpc";
import { SITE_URL } from "./site";
import { verifyAssertion, type AssertionResponse, type VerifyReason } from "./webauthn-assert";

/**
 * Organizer sign-in (event mode, testnet only).
 *
 * Identity = the passkey smart-wallet C-address (`player.publicKey`, the same identity the app already uses
 * for passkey players), proven by a WebAuthn assertion whose credential id is a LIVE secp256r1 signer of that
 * wallet on-chain. The server stores nothing about organizers: the public key is read from the wallet
 * contract (SignerKey::Secp256r1(keyId) -> SignerVal), so nobody can bind a wallet they do not control.
 *
 * Challenge: stateless HMAC-signed `nonce(16) | expiryMs(8) | mac(32)`, burned on use through the same Blob
 * marker store as the relayer rate limits (concurrent replays can only over-deny, never over-allow).
 * Session: httpOnly + Secure + SameSite=Strict cookie carrying `payload.mac`, HMAC-SHA256 with
 * ORGANIZER_SESSION_SECRET (>= 32 chars; missing = everything fails closed).
 */
export const SESSION_COOKIE = "loot_org";
export const CHALLENGE_TTL_MS = 120_000;
export const SESSION_TTL_MS = 4 * 60 * 60 * 1000;

export class OrganizerAuthNotConfigured extends Error {
  constructor() {
    super("ORGANIZER_SESSION_SECRET is missing or shorter than 32 characters");
    this.name = "OrganizerAuthNotConfigured";
  }
}

export function readSecret(env: Record<string, string | undefined> = process.env): Buffer {
  const s = (env.ORGANIZER_SESSION_SECRET ?? "").trim();
  if (s.length < 32) throw new OrganizerAuthNotConfigured();
  return Buffer.from(s, "utf8");
}

const toSecret = (s: string | Buffer) => (typeof s === "string" ? Buffer.from(s, "utf8") : s);
const mac = (secret: string | Buffer, domain: string, data: Buffer) =>
  createHmac("sha256", toSecret(secret)).update(domain).update("\0").update(data).digest();
const safeEq = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

// ---------- challenge ----------
export function issueChallenge(i: { secret: string | Buffer; now: number }): string {
  const body = Buffer.concat([randomBytes(16), Buffer.alloc(8)]);
  body.writeBigUInt64BE(BigInt(i.now + CHALLENGE_TTL_MS), 16);
  return Buffer.concat([body, mac(i.secret, "loot-org-chal:v1", body)]).toString("base64url");
}

export type ChallengeResult = { ok: true } | { ok: false; reason: "invalid" | "expired" | "replayed" | "unavailable" };

export async function consumeChallenge(i: { secret: string | Buffer; challenge: string; store: MarkerStore; now: number }): Promise<ChallengeResult> {
  if (typeof i.challenge !== "string" || !/^[A-Za-z0-9_-]+$/.test(i.challenge)) return { ok: false, reason: "invalid" };
  const raw = Buffer.from(i.challenge, "base64url");
  if (raw.length !== 56) return { ok: false, reason: "invalid" };
  const body = raw.subarray(0, 24);
  if (!safeEq(raw.subarray(24), mac(i.secret, "loot-org-chal:v1", body))) return { ok: false, reason: "invalid" };
  if (BigInt(i.now) > body.readBigUInt64BE(16)) return { ok: false, reason: "expired" };
  const prefix = `event/testnet/org/chal/${body.subarray(0, 16).toString("hex")}/`;
  try {
    // Preferred: one fixed key written with overwrite disabled, so exactly one writer wins even under concurrency.
    if (i.store.addOnce) return (await i.store.addOnce(`${prefix}burn.json`)) ? { ok: true } : { ok: false, reason: "replayed" };
    const r = await recordHit(i.store, prefix, 1);
    return r.ok ? { ok: true } : { ok: false, reason: "replayed" };
  } catch (e) {
    console.error("organizer challenge store error", (e as Error)?.name);
    return { ok: false, reason: "unavailable" };
  }
}

// ---------- session ----------
export type OrganizerSession = { organizer: string; keyId: string; iat: number; exp: number };

export function signSession(i: { secret: string | Buffer; organizer: string; keyId: string; now: number }): string {
  const payload = Buffer.from(JSON.stringify({ sub: i.organizer, kid: i.keyId, iat: i.now, exp: i.now + SESSION_TTL_MS }));
  return `${payload.toString("base64url")}.${mac(i.secret, "loot-org-sess:v1", payload).toString("base64url")}`;
}

export function verifySession(i: { secret: string | Buffer; token: string; now: number }): OrganizerSession | null {
  if (typeof i.token !== "string") return null;
  const [p, s, extra] = i.token.split(".");
  if (!p || !s || extra !== undefined) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(p) || !/^[A-Za-z0-9_-]+$/.test(s)) return null;
  const payload = Buffer.from(p, "base64url");
  if (!safeEq(Buffer.from(s, "base64url"), mac(i.secret, "loot-org-sess:v1", payload))) return null;
  try {
    const j = JSON.parse(payload.toString("utf8")) as { sub?: unknown; kid?: unknown; iat?: unknown; exp?: unknown };
    if (typeof j.sub !== "string" || typeof j.kid !== "string" || typeof j.iat !== "number" || typeof j.exp !== "number") return null;
    if (i.now > j.exp) return null;
    return { organizer: j.sub, keyId: j.kid, iat: j.iat, exp: j.exp };
  } catch {
    return null;
  }
}

export const sessionCookieOptions = () => ({
  httpOnly: true,
  secure: true,
  sameSite: "strict" as const,
  path: "/",
  maxAge: SESSION_TTL_MS / 1000,
});

// ---------- on-chain signer lookup ----------
export type SignerLookup = (contractId: string, keyId: string) => Promise<Uint8Array | null>;

const SIGNER_KEY_UDT = xdr.ScSpecTypeDef.scSpecTypeUdt(new xdr.ScSpecTypeUdt({ name: "SignerKey" }));
const SIGNER_VAL_UDT = xdr.ScSpecTypeDef.scSpecTypeUdt(new xdr.ScSpecTypeUdt({ name: "SignerVal" }));

/**
 * Reads SignerKey::Secp256r1(keyId) from the wallet contract (temporary, then persistent, like the wallet's
 * own lookup). Null = authoritatively absent; transport errors propagate (never mistaken for "absent").
 */
export async function lookupSecp256r1Signer(
  rpc: Pick<Server, "getLedgerEntries" | "getLatestLedger">,
  spec: contract.Spec,
  contractId: string,
  keyId: string,
): Promise<Uint8Array | null> {
  const key = spec.nativeToScVal({ tag: "Secp256r1", values: [Buffer.from(keyId, "base64url")] }, SIGNER_KEY_UDT);
  for (const durability of [Durability.Temporary, Durability.Persistent]) {
    const ledgerKey = xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: new Address(contractId).toScAddress(),
        key,
        durability: durability === Durability.Temporary ? xdr.ContractDataDurability.temporary() : xdr.ContractDataDurability.persistent(),
      }),
    );
    const res = await rpc.getLedgerEntries(ledgerKey);
    const entry = res.entries[0];
    if (!entry) continue;
    // A lapsed entry can still be returned until it is evicted; it is not a live signer.
    if (entry.liveUntilLedgerSeq !== undefined && entry.liveUntilLedgerSeq < res.latestLedger) continue;
    const val = spec.scValToNative(entry.val.contractData().val(), SIGNER_VAL_UDT) as { tag: string; values: readonly unknown[] };
    if (val.tag !== "Secp256r1") return null;
    // Only a full-power key identifies an organizer: no limits (values[2] = SignerLimits(None)).
    const limits = (val.values[2] as readonly unknown[] | undefined)?.[0];
    if (limits !== undefined && limits !== null) return null;
    // values[1] = Option<u64> unix-seconds expiration, compared with the latest ledger close time from the same RPC
    // (the wallet contract's own rule); only fetched when an expiration is set.
    const exp = (val.values[1] as readonly unknown[] | undefined)?.[0];
    if (exp !== undefined && exp !== null) {
      const close = BigInt((await rpc.getLatestLedger()).closeTime);
      if (close > BigInt(exp as bigint | number | string)) return null;
    }
    const pk = new Uint8Array(val.values[0] as Uint8Array);
    return pk.length === 65 ? pk : null;
  }
  return null;
}

/** Default lookup: the request's network RPC (with failover). */
export const onchainSignerLookup: SignerLookup = async (contractId, keyId) => {
  const { NETWORK } = await cfg();
  const spec = new PasskeyClient({ contractId, rpcUrl: NETWORK.rpcUrl, networkPassphrase: NETWORK.passphrase }).spec;
  return withRpc((rpc) => lookupSecp256r1Signer(rpc, spec, contractId, keyId));
};

// ---------- sign-in ----------
export type SignInBody = { contractId: string; keyId: string; challenge: string; response: AssertionResponse };
export type SignInFailure = "bad_request" | "invalid" | "expired" | "replayed" | "unavailable" | "unknown_signer" | Exclude<VerifyReason, "bad_input"> | "bad_input";
export type SignInResult = { ok: true; token: string; organizer: string; keyId: string } | { ok: false; reason: SignInFailure };

export async function signIn(i: {
  secret: string | Buffer;
  store: MarkerStore;
  lookup: SignerLookup;
  expectedOrigins: readonly string[];
  expectedRpId: string;
  now: number;
  body: SignInBody;
}): Promise<SignInResult> {
  const { contractId, keyId, challenge, response } = i.body ?? ({} as SignInBody);
  if (
    typeof contractId !== "string" ||
    !StrKey.isValidContract(contractId) ||
    typeof keyId !== "string" ||
    !/^[A-Za-z0-9_-]{1,1024}$/.test(keyId) ||
    typeof challenge !== "string" ||
    !response ||
    typeof response !== "object"
  ) {
    return { ok: false, reason: "bad_request" };
  }
  // Single use: the challenge is burned before anything else is evaluated, so a replay never gets a second try.
  const c = await consumeChallenge({ secret: i.secret, challenge, store: i.store, now: i.now });
  if (!c.ok) return c;
  let publicKey: Uint8Array | null;
  try {
    publicKey = await i.lookup(contractId, keyId);
  } catch (e) {
    console.error("organizer signer lookup failed", (e as Error)?.name);
    return { ok: false, reason: "unavailable" };
  }
  if (!publicKey) return { ok: false, reason: "unknown_signer" };
  const v = await verifyAssertion({
    publicKey,
    expectedChallenge: challenge,
    expectedOrigins: i.expectedOrigins,
    expectedRpId: i.expectedRpId,
    response,
  });
  if (!v.ok) return v;
  return { ok: true, token: signSession({ secret: i.secret, organizer: contractId, keyId, now: i.now }), organizer: contractId, keyId };
}

/** Where assertions must come from: the canonical site; on a local dev server, that server's own origin. */
export function expectedRp(reqUrl: URL, env: Record<string, string | undefined> = process.env): { origins: string[]; rpId: string } {
  const loopback = reqUrl.hostname === "localhost" || reqUrl.hostname === "127.0.0.1";
  const local = loopback && (env.NODE_ENV !== "production" || env.ORGANIZER_ALLOW_LOOPBACK === "1");
  if (local) return { origins: [reqUrl.origin], rpId: reqUrl.hostname };
  const site = new URL(SITE_URL);
  return { origins: [site.origin], rpId: site.hostname };
}

// ---------- route helper ----------
export type OrganizerAuth = { organizer: string; keyId: string };

/**
 * For future event routes: `const a = await requireOrganizer(req); if (a instanceof NextResponse) return a;`.
 * 404 off testnet, 503 when the secret is missing (fail closed), 401 without a valid session cookie.
 * Money-moving and export/close routes MUST pass `{ recheckSigner: true }` so a removed/expired signer cannot keep a session.
 */
export async function requireOrganizer(
  req: { headers: Headers },
  opts: { now?: number; recheckSigner?: boolean; lookup?: SignerLookup } = {},
): Promise<OrganizerAuth | NextResponse> {
  const off = await eventModeGate();
  if (off) return off;
  let secret: Buffer;
  try {
    secret = readSecret();
  } catch {
    return NextResponse.json({ error: "organizer sign-in is not configured", code: "not_configured" }, { status: 503 });
  }
  const token = (req.headers.get("cookie") ?? "")
    .split(";")
    .map((p) => p.trim())
    .find((p) => p.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1);
  const s = token ? verifySession({ secret, token, now: opts.now ?? Date.now() }) : null;
  if (!s) return NextResponse.json({ error: "organizer sign-in required", code: "unauthorized" }, { status: 401 });
  if (opts.recheckSigner) {
    // Revocation: the cookie is valid for hours, so routes that move money or export data re-read the wallet and
    // require the signing key to still be live, unexpired and unlimited. An unreadable chain denies (never stale-trust).
    try {
      if (!(await (opts.lookup ?? onchainSignerLookup)(s.organizer, s.keyId))) {
        return NextResponse.json({ error: "organizer sign-in required", code: "signer_revoked" }, { status: 401 });
      }
    } catch (e) {
      console.error("organizer signer recheck failed", (e as Error)?.name);
      return NextResponse.json({ error: "temporarily unavailable", code: "unavailable" }, { status: 503 });
    }
  }
  return { organizer: s.organizer, keyId: s.keyId };
}

/**
 * Login-CSRF guard for state-changing organizer calls (POST/DELETE): JSON content type (a cross-site HTML form
 * cannot send it without a CORS preflight) AND an Origin equal to the canonical origin. 403 otherwise.
 */
export function csrfGate(req: { headers: Headers; url: string }): NextResponse | null {
  const ct = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  const origin = req.headers.get("origin");
  if (ct === "application/json" && origin && origin === expectedRp(new URL(req.url)).origins[0]) return null;
  return NextResponse.json({ error: "forbidden", code: "bad_origin" }, { status: 403 });
}
