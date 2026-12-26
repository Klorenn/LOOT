import { describe, expect, it } from "vitest";
import { EventKeyNotConfigured, eventKey, open, seal } from "./event-crypto";

const env = { EVENT_KEY_SECRET: "k".repeat(32) };

describe("event secrets at rest", () => {
  it("round-trips and never stores the plaintext", () => {
    const k = eventKey(env);
    const s = seal(k, "abc", JSON.stringify({ secret: "SSECRET" }));
    expect(s).not.toContain("SSECRET");
    expect(Buffer.from(s, "base64url").toString("latin1")).not.toContain("SSECRET");
    expect(open(k, "abc", s)).toBe('{"secret":"SSECRET"}');
  });
  it("two seals of the same value differ (random iv)", () => {
    const k = eventKey(env);
    expect(seal(k, "a", "x")).not.toBe(seal(k, "a", "x"));
  });
  it("refuses another key, another event code and a tampered blob", () => {
    const k = eventKey(env);
    const s = seal(k, "event-1", "x");
    expect(() => open(eventKey({ EVENT_KEY_SECRET: "z".repeat(32) }), "event-1", s)).toThrow();
    expect(() => open(k, "event-2", s)).toThrow();
    const b = Buffer.from(s, "base64url");
    b[b.length - 1] ^= 1;
    expect(() => open(k, "event-1", b.toString("base64url"))).toThrow();
    expect(() => open(k, "event-1", "AAAA")).toThrow();
  });
  it("fails closed without a secret of at least 32 characters", () => {
    expect(() => eventKey({})).toThrow(EventKeyNotConfigured);
    expect(() => eventKey({ EVENT_KEY_SECRET: "short" })).toThrow(EventKeyNotConfigured);
  });
});
