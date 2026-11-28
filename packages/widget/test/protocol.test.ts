import { describe, expect, it } from "vitest";
import { MSG_TYPE, PROTOCOL_VERSION, acceptMessage, createNonce } from "../src/protocol";

const ORIGIN = "https://www.findloot.xyz";
const popup = {} as unknown as MessageEventSource;
const nonce = "n".repeat(22);
const expected = { origin: ORIGIN, source: popup, nonce, chestRef: "42" };
const good = { type: MSG_TYPE, v: PROTOCOL_VERSION, nonce, status: "claimed", chestRef: "42", txHash: "ab".repeat(32) };
const ev = (over: Partial<{ origin: string; source: unknown; data: unknown }> = {}) => ({
  origin: ORIGIN,
  source: popup,
  data: good,
  ...over,
}) as { origin: string; source: MessageEventSource | null; data: unknown };

describe("acceptMessage", () => {
  it("accepts a well-formed message from the popup", () => {
    expect(acceptMessage(ev(), expected)).toEqual(good);
  });
  it("rejects another origin", () => {
    expect(acceptMessage(ev({ origin: "https://evil.example" }), expected)).toBeNull();
    expect(acceptMessage(ev({ origin: "null" }), expected)).toBeNull();
  });
  it("rejects another source window even with the right origin", () => {
    expect(acceptMessage(ev({ source: {} }), expected)).toBeNull();
    expect(acceptMessage(ev({ source: null }), expected)).toBeNull();
  });
  it("rejects a wrong nonce", () => {
    expect(acceptMessage(ev({ data: { ...good, nonce: "x".repeat(22) } }), expected)).toBeNull();
  });
  it("rejects wrong version, type, status or chestRef", () => {
    expect(acceptMessage(ev({ data: { ...good, v: 2 } }), expected)).toBeNull();
    expect(acceptMessage(ev({ data: { ...good, type: "other" } }), expected)).toBeNull();
    expect(acceptMessage(ev({ data: { ...good, status: "hacked" } }), expected)).toBeNull();
    expect(acceptMessage(ev({ data: { ...good, chestRef: "43" } }), expected)).toBeNull();
  });
  it("rejects non-object payloads", () => {
    for (const data of [null, undefined, "str", 5, []]) expect(acceptMessage(ev({ data }), expected)).toBeNull();
  });
  it("returns only known fields and caps the error length", () => {
    const r = acceptMessage(
      ev({ data: { ...good, status: "error", txHash: undefined, error: "x".repeat(1000), extra: "<img onerror=1>" } }),
      expected,
    );
    expect(r).not.toBeNull();
    expect(r).not.toHaveProperty("extra");
    expect(r!.error!.length).toBeLessThanOrEqual(300);
  });
  it("drops a non-string txHash", () => {
    const r = acceptMessage(ev({ data: { ...good, txHash: { a: 1 } } }), expected);
    expect(r).not.toHaveProperty("txHash");
  });
});

describe("createNonce", () => {
  it("is url-safe, long enough and unique", () => {
    const a = createNonce();
    expect(a).toMatch(/^[A-Za-z0-9_-]{22,64}$/);
    expect(createNonce()).not.toBe(a);
  });
});
