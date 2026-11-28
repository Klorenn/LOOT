import { describe, expect, it } from "vitest";
import { normalizeNetwork, buildApiUrl, buildChestUrl, buildClaimUrl, isValidChestRef, normalizeOrigin } from "../src/url";

describe("normalizeOrigin", () => {
  it("defaults to the Loot origin", () => {
    expect(normalizeOrigin(undefined)).toBe("https://www.findloot.xyz");
  });
  it("reduces to a bare origin", () => {
    expect(normalizeOrigin("https://findloot.xyz/some/path?x=1")).toBe("https://findloot.xyz");
  });
  it("allows http only for localhost", () => {
    expect(normalizeOrigin("http://localhost:3000")).toBe("http://localhost:3000");
    expect(normalizeOrigin("http://127.0.0.1:3000")).toBe("http://127.0.0.1:3000");
    expect(() => normalizeOrigin("http://findloot.xyz")).toThrow();
  });
  it("rejects junk", () => {
    for (const bad of ["javascript:alert(1)", "*", "null", "not a url", "ftp://x.com", "https://user:pw@x.com"])
      expect(() => normalizeOrigin(bad)).toThrow();
  });
});

describe("chest ref", () => {
  it("accepts ids and codes, rejects path tricks", () => {
    expect(isValidChestRef("42")).toBe(true);
    expect(isValidChestRef("abc123xy")).toBe(true);
    for (const bad of ["", "../x", "a/b", "a?b", "a#b", "<s>", "a".repeat(65), " 1"]) expect(isValidChestRef(bad)).toBe(false);
  });
});

describe("url builders", () => {
  const o = "https://www.findloot.xyz";
  it("builds the api url", () => expect(buildApiUrl(o, "42")).toBe(`${o}/api/chests/42`));
  it("builds the chest fallback url", () => expect(buildChestUrl(o, "42")).toBe(`${o}/chest/42`));
  it("builds the popup url with hostOrigin and nonce", () => {
    const u = new URL(buildClaimUrl(o, "42", { hostOrigin: "https://blog.example", nonce: "abc" }));
    expect(u.origin).toBe(o);
    expect(u.pathname).toBe("/widget/claim/42");
    expect(u.searchParams.get("hostOrigin")).toBe("https://blog.example");
    expect(u.searchParams.get("nonce")).toBe("abc");
  });
  it("throws on an invalid ref", () => {
    expect(() => buildApiUrl(o, "../x")).toThrow();
  });
});

describe("network", () => {
  const o = "https://www.findloot.xyz";
  it("validates", () => {
    expect(normalizeNetwork(undefined)).toBeUndefined();
    expect(normalizeNetwork("mainnet")).toBe("mainnet");
    expect(normalizeNetwork("testnet")).toBe("testnet");
    expect(() => normalizeNetwork("devnet")).toThrow();
  });
  it("adds it to the api and claim urls only when set", () => {
    expect(buildApiUrl(o, "42", "testnet")).toBe(`${o}/api/chests/42?net=testnet`);
    expect(buildApiUrl(o, "42")).toBe(`${o}/api/chests/42`);
    const u = new URL(buildClaimUrl(o, "42", { hostOrigin: "https://h.example", nonce: "n", network: "mainnet" }));
    expect(u.searchParams.get("network")).toBe("mainnet");
    expect(new URL(buildClaimUrl(o, "42", { hostOrigin: "https://h.example", nonce: "n" })).searchParams.has("network")).toBe(false);
  });
});
