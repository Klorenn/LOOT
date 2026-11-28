export const DEFAULT_ORIGIN = "https://www.findloot.xyz";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Chest refs are numeric ids or short url-safe codes. Never a path. */
export function isValidChestRef(ref: unknown): ref is string {
  return typeof ref === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(ref);
}

/** Reduces a configured Loot origin to a bare origin. https only; http only for localhost. */
export function normalizeOrigin(raw?: string): string {
  if (raw === undefined || raw === "") return DEFAULT_ORIGIN;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error(`Invalid Loot origin: ${raw}`);
  }
  if (u.username || u.password) throw new Error("Loot origin must not carry credentials");
  const ok = u.protocol === "https:" || (u.protocol === "http:" && LOCAL_HOSTS.has(u.hostname));
  if (!ok) throw new Error(`Loot origin must be https (or http://localhost): ${raw}`);
  return u.origin;
}

function need(ref: string): string {
  if (!isValidChestRef(ref)) throw new Error(`Invalid chest ref: ${String(ref)}`);
  return ref;
}

export const buildApiUrl = (origin: string, ref: string) => `${origin}/api/chests/${need(ref)}`;
export const buildChestUrl = (origin: string, ref: string) => `${origin}/chest/${need(ref)}`;

export function buildClaimUrl(origin: string, ref: string, p: { hostOrigin: string; nonce: string }): string {
  const q = new URLSearchParams({ hostOrigin: p.hostOrigin, nonce: p.nonce });
  return `${origin}/widget/claim/${need(ref)}?${q.toString()}`;
}
