import { describe, expect, it, vi } from "vitest";

const conf = { net: "testnet", IS_MAINNET: false };
vi.mock("@/lib/cfg", () => ({ cfg: async () => conf }));

import { eventModeEnabled, eventModeGate } from "./event-mode";

describe("eventModeEnabled", () => {
  it("is on for testnet", () => {
    expect(eventModeEnabled({ net: "testnet", IS_MAINNET: false })).toBe(true);
  });
  it("is off for mainnet", () => {
    expect(eventModeEnabled({ net: "mainnet", IS_MAINNET: true })).toBe(false);
  });
  it("fails closed on any inconsistent or unknown config", () => {
    expect(eventModeEnabled({ net: "testnet", IS_MAINNET: true })).toBe(false);
    expect(eventModeEnabled({ net: "mainnet", IS_MAINNET: false })).toBe(false);
    expect(eventModeEnabled({ net: "futurenet" as never, IS_MAINNET: false })).toBe(false);
    expect(eventModeEnabled(null as never)).toBe(false);
  });
});

describe("eventModeGate (routes)", () => {
  it("returns null on testnet", async () => {
    conf.net = "testnet";
    conf.IS_MAINNET = false;
    expect(await eventModeGate()).toBeNull();
  });
  it("returns a bare 404 on mainnet", async () => {
    conf.net = "mainnet";
    conf.IS_MAINNET = true;
    const res = await eventModeGate();
    expect(res?.status).toBe(404);
  });
});
