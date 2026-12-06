import { afterEach, describe, expect, it } from "vitest";
import { relayMaxFee } from "./relay-fee-cap";

const T = { IS_MAINNET: false };
const M = { IS_MAINNET: true };
afterEach(() => {
  delete process.env.RELAY_MAX_FEE_STROOPS;
  delete process.env.RELAY_MAX_DEPLOY_FEE_STROOPS;
  delete process.env.RELAY_MAX_FEE_STROOPS_MAINNET;
  delete process.env.RELAY_MAX_CLAIM_V2_FEE_STROOPS;
});

describe("relayMaxFee", () => {
  it("testnet ordinary txs are capped at 10 XLM, not 600", () => {
    for (const k of ["claim", "create_chest", "close_chest", "transfer"] as const) expect(relayMaxFee(T, k)).toBe(BigInt(100_000_000));
    expect(relayMaxFee(T)).toBe(BigInt(100_000_000));
  });
  it("testnet wallet deploy cap = measured cost (8,188,919 stroops, 2026-12-06) with >=3x headroom, not a 600 XLM blank check", () => {
    const cap = relayMaxFee(T, "wallet_deploy");
    expect(cap).toBe(BigInt(30_000_000));
    expect(cap).toBeGreaterThanOrEqual(BigInt(8_188_919) * BigInt(3));
    expect(cap).toBeLessThan(relayMaxFee(T, "claim"));
  });
  it("mainnet wallet deploy cap stays 10,000,000 and ignores the testnet deploy variable", () => {
    process.env.RELAY_MAX_DEPLOY_FEE_STROOPS = "999999999";
    expect(relayMaxFee(M, "wallet_deploy")).toBe(BigInt(10_000_000));
  });
  it("testnet v2 claims: cap covers the passkey claim measured 2026-12-06 (26,425,250 stroops) with margin, stays under the 10 XLM generic cap", () => {
    const cap = relayMaxFee(T, "claim_v2");
    expect(cap).toBe(BigInt(50_000_000));
    expect(cap).toBeGreaterThanOrEqual(BigInt(26_425_250)); // accepted
    expect(cap).toBeLessThan(relayMaxFee(T, "claim"));
    expect(BigInt(52_850_500)).toBeGreaterThan(cap); // 2x today's fee is refused
  });
  it("testnet v2 claim cap env override still applies", () => {
    process.env.RELAY_MAX_CLAIM_V2_FEE_STROOPS = "7000000";
    expect(relayMaxFee(T, "claim_v2")).toBe(BigInt(7_000_000));
  });
  it("mainnet v2 claim cap is unchanged (0.3 XLM) and ignores the testnet claim variable", () => {
    process.env.RELAY_MAX_CLAIM_V2_FEE_STROOPS = "999999999";
    expect(relayMaxFee(M, "claim_v2")).toBe(BigInt(3_000_000));
  });
  it("mainnet defaults are unchanged and ignore testnet variables", () => {
    process.env.RELAY_MAX_FEE_STROOPS = "999999999999";
    expect(relayMaxFee(M, "claim")).toBe(BigInt(3_000_000));
    expect(relayMaxFee(M, "wallet_deploy")).toBe(BigInt(10_000_000));
  });
  it("env overrides apply per network", () => {
    process.env.RELAY_MAX_FEE_STROOPS = "5000000";
    expect(relayMaxFee(T, "claim")).toBe(BigInt(5_000_000));
    process.env.RELAY_MAX_DEPLOY_FEE_STROOPS = "7000000000";
    expect(relayMaxFee(T, "wallet_deploy")).toBe(BigInt(7_000_000_000));
  });
});
