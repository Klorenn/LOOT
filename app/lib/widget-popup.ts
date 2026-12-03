import { decodeChestId } from "./chest-code";

/** Popup side of the embeddable widget protocol (packages/widget/src/protocol.ts is the other side). */
export const WIDGET_MSG_TYPE = "loot:claim:result";
export const WIDGET_PROTOCOL_VERSION = 1;

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Validates the host origin passed in the popup query. Returns a canonical bare origin or null.
 * https only; http://localhost only when `dev` is true. Never "*", "null", javascript:, paths or credentials.
 */
export function parseHostOrigin(raw: unknown, dev: boolean): string | null {
  if (typeof raw !== "string" || raw === "" || raw === "*" || raw === "null") return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.username || u.password) return null;
  const ok = u.protocol === "https:" || (dev && u.protocol === "http:" && LOCAL_HOSTS.has(u.hostname));
  if (!ok) return null;
  // Canonical bare origin only: rejects paths, queries, fragments, trailing slash, odd casing/whitespace.
  return u.origin === raw ? u.origin : null;
}

export function parseNonce(raw: unknown): string | null {
  return typeof raw === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(raw) ? raw : null;
}

/** `/widget/claim/<ref>`: numeric chest id or Sqids code. */
export function resolveWidgetRef(ref: string): number | null {
  // All-digit strings are numeric refs (registry v2 refs are >= 1e9, so 10+ digits), never Sqids codes.
  if (/^\d+$/.test(ref)) {
    const n = Number(ref);
    return Number.isSafeInteger(n) ? n : null;
  }
  // decodeChestId can throw on all-digit strings that decode to an unsafe integer.
  try {
    return decodeChestId(ref);
  } catch {
    return null;
  }
}

export type WidgetStatus = "claimed" | "cancelled" | "error";

export interface WidgetResult {
  type: typeof WIDGET_MSG_TYPE;
  v: typeof WIDGET_PROTOCOL_VERSION;
  nonce: string;
  status: WidgetStatus;
  chestRef: string;
  txHash?: string;
  error?: string;
}

export function buildResult(p: {
  status: WidgetStatus;
  nonce: string;
  chestRef: string;
  txHash?: string;
  error?: string;
}): WidgetResult {
  const r: WidgetResult = {
    type: WIDGET_MSG_TYPE,
    v: WIDGET_PROTOCOL_VERSION,
    nonce: p.nonce,
    status: p.status,
    chestRef: p.chestRef,
  };
  if (p.txHash) r.txHash = p.txHash;
  if (p.error) r.error = p.error.slice(0, 300);
  return r;
}

/** Posts to the opener with an explicit targetOrigin (re-validated here). Returns whether it posted. */
export function postResult(
  opener: { postMessage: (m: unknown, targetOrigin: string) => void } | null,
  hostOrigin: string,
  msg: WidgetResult,
  dev: boolean,
): boolean {
  if (!opener) return false;
  const target = parseHostOrigin(hostOrigin, dev);
  if (!target) return false;
  opener.postMessage(msg, target);
  return true;
}

/**
 * Copy for the "the host asked for another network" screen. The popup never switches by itself: the player has to
 * press the button (mainnet is real funds). Null when there is nothing to ask.
 */
export function networkSwitchPrompt(
  requested: "mainnet" | "testnet" | null,
  effective: "mainnet" | "testnet",
): { target: "mainnet" | "testnet"; title: string; body: string; button: string } | null {
  if (!networkMismatch(requested, effective) || !requested) return null;
  const label = (n: "mainnet" | "testnet") => (n === "mainnet" ? "Mainnet" : "Testnet");
  return {
    target: requested,
    title: `This chest is on ${label(requested)}`,
    body:
      `This chest is on ${label(requested)}, but Loot is set to ${label(effective)} in this browser. Nothing was claimed. ` +
      (requested === "mainnet"
        ? "Mainnet uses real funds, so we ask before switching. "
        : "Testnet uses play funds, so we ask before switching. ") +
      "Switch to continue with this chest.",
    button: `Switch to ${label(requested)} and continue`,
  };
}

/** The popup refuses to claim when the widget asked for a network other than the one it is running on. */
export function networkMismatch(requested: "mainnet" | "testnet" | null, effective: "mainnet" | "testnet"): boolean {
  return requested !== null && requested !== effective;
}
