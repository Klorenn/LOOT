/** Message protocol between the Loot popup and the host page. Versioned, typed, nonce-bound. */
export const MSG_TYPE = "loot:claim:result";
export const PROTOCOL_VERSION = 1;

export type ClaimStatus = "claimed" | "cancelled" | "error";
const STATUSES: readonly string[] = ["claimed", "cancelled", "error"];

export interface ClaimResult {
  type: typeof MSG_TYPE;
  v: typeof PROTOCOL_VERSION;
  nonce: string;
  status: ClaimStatus;
  chestRef: string;
  txHash?: string;
  error?: string;
}

export interface Expected {
  /** The configured Loot origin (e.g. https://www.findloot.xyz). */
  origin: string;
  /** The popup window this widget opened. */
  source: MessageEventSource | null;
  nonce: string;
  chestRef: string;
}

const MAX_ERROR = 300;
const MAX_HASH = 128;

/** Random url-safe nonce (128 bits). */
export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Returns a sanitized result only if the event comes from the expected origin AND the popup we
 * opened AND carries the right type, version, nonce and chest. Anything else returns null.
 */
export function acceptMessage(
  event: { origin: string; source: MessageEventSource | null; data: unknown },
  expected: Expected,
): ClaimResult | null {
  if (event.origin !== expected.origin) return null;
  if (!expected.source || event.source !== expected.source) return null;
  const d = event.data;
  if (typeof d !== "object" || d === null || Array.isArray(d)) return null;
  const m = d as Record<string, unknown>;
  if (m.type !== MSG_TYPE || m.v !== PROTOCOL_VERSION) return null;
  if (m.nonce !== expected.nonce) return null;
  if (typeof m.status !== "string" || !STATUSES.includes(m.status)) return null;
  if (m.chestRef !== expected.chestRef) return null;
  const out: ClaimResult = {
    type: MSG_TYPE,
    v: PROTOCOL_VERSION,
    nonce: m.nonce as string,
    status: m.status as ClaimStatus,
    chestRef: m.chestRef as string,
  };
  if (typeof m.txHash === "string" && m.txHash.length <= MAX_HASH) out.txHash = m.txHash;
  if (typeof m.error === "string") out.error = m.error.slice(0, MAX_ERROR);
  return out;
}
