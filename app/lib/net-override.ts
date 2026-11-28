import { parseNet, type Net } from "./network";

/**
 * Per-request network override for the PUBLIC chest read used by the embeddable widget.
 * A third-party page cannot send the user's loot_net cookie, so `GET /api/chests/<ref>?net=` is turned
 * by proxy.ts into this request header, which instrumentation.ts prefers over the cookie. It never sets a cookie.
 */
export const NET_OVERRIDE_HEADER = "x-loot-net";

export function apiNetOverride(method: string, pathname: string, netParam: string | null): Net | null {
  if (method !== "GET") return null;
  if (!/^\/api\/chests\/(\d{1,9}|[a-z0-9]{8,32})$/.test(pathname)) return null;
  return parseNet(netParam);
}

/**
 * Fail-closed gate for an explicit `?net=` on the public chest read: if the requested network is not the
 * one the server resolved (e.g. mainnet not configured falls back to testnet), the data must not be served.
 */
export function netGate(netParam: string | null, effective: Net): "ok" | "bad" | "unavailable" {
  if (netParam === null) return "ok";
  const want = parseNet(netParam);
  if (!want) return "bad";
  return want === effective ? "ok" : "unavailable";
}
