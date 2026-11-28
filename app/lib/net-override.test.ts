import { describe, expect, it } from "vitest";
import { NET_OVERRIDE_HEADER, apiNetOverride, netGate } from "./net-override";
import { networkMismatch } from "./widget-popup";

describe("apiNetOverride", () => {
  it("honours ?net= only on GET /api/chests/<id or code>", () => {
    expect(apiNetOverride("GET", "/api/chests/6", "mainnet")).toBe("mainnet");
    expect(apiNetOverride("GET", "/api/chests/tzgqv5iy", "testnet")).toBe("testnet");
    expect(apiNetOverride("GET", "/api/chests/1000000140", "testnet")).toBe("testnet");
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

describe("netGate", () => {
  it("passes when no net was requested or it is the effective one", () => {
    expect(netGate(null, "testnet")).toBe("ok");
    expect(netGate("testnet", "testnet")).toBe("ok");
    expect(netGate("mainnet", "mainnet")).toBe("ok");
  });
  it("fails closed when the requested network is not the effective (configured) one", () => {
    expect(netGate("mainnet", "testnet")).toBe("unavailable");
  });
  it("rejects an unknown network value", () => {
    expect(netGate("devnet", "testnet")).toBe("bad");
  });
});
