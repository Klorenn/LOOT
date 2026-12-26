import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Event secrets at rest (testnet only). Each event has its own Stellar account; its secret key and the chest salts
 * are sealed with AES-256-GCM under EVENT_KEY_SECRET, an environment secret that is NOT the organizer session
 * secret nor the relayer key. Missing or short secret = everything fails closed (no event can be created or opened).
 * Wire format: base64url( iv(12) | tag(16) | ciphertext ), with the event code as additional authenticated data so a
 * sealed blob cannot be moved to another event.
 */
export class EventKeyNotConfigured extends Error {
  constructor() {
    super("EVENT_KEY_SECRET is missing or shorter than 32 characters");
    this.name = "EventKeyNotConfigured";
  }
}

export function eventKey(env: Record<string, string | undefined> = process.env): Buffer {
  const s = env.EVENT_KEY_SECRET?.trim() ?? "";
  if (s.length < 32) throw new EventKeyNotConfigured();
  return createHash("sha256").update(`loot-event-key:${s}`).digest();
}

export function seal(key: Buffer, aad: string, plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64url");
}

/** Throws on a wrong key, a tampered blob or a different `aad`. */
export function open(key: Buffer, aad: string, sealed: string): string {
  const b = Buffer.from(sealed, "base64url");
  if (b.length < 29) throw new Error("sealed value too short");
  const d = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
  d.setAAD(Buffer.from(aad));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}
