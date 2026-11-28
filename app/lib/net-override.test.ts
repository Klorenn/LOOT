import { describe, expect, it } from "vitest";
import { NET_OVERRIDE_HEADER, apiNetOverride } from "./net-override";
import { networkMismatch } from "./widget-popup";

describe("apiNetOverride", () => {
  it("honours ?net= only on GET /api/chests/<id or code>", () => {
    expect(apiNetOverride("GET", "/api/chests/6", "mainnet")).toBe("mainnet");
    expect(apiNetOverride("GET", "/api/chests/tzgqv5iy", "testnet")).toBe("testnet");
  });
  it("ignores other routes, methods and junk", () => {
    expect(apiNetOverride("POST", "/api/chests/6", "mainnet")).toBeNull();
    expect(apiNetOverride("GET", "/api/chests/6/close", "mainnet")).toBeNull();
    expect(apiNetOverride("GET", "/api/relay", "mainnet")).toBeNull();
    expect(apiNetOverride("GET", "/api/chests/6", "devnet")).toBeNull();
    expect(apiNetOverride("GET", "/api/chests/6", null)).toBeNull();
  });
  it("header name is stable", () => expect(NET_OVERRIDE_HEADER).toBe("x-loot-net"));
});

describe("networkMismatch", () => {
  it("is false when nothing was requested or it matches", () => {
    expect(networkMismatch(null, "testnet")).toBe(false);
    expect(networkMismatch("testnet", "testnet")).toBe(false);
  });
  it("is true when the popup network differs from the requested one", () => {
    expect(networkMismatch("mainnet", "testnet")).toBe(true);
  });
});
