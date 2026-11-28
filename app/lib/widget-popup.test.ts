import { describe, expect, it, vi } from "vitest";
import { encodeChestId } from "./chest-code";
import { buildResult, parseHostOrigin, parseNonce, postResult, resolveWidgetRef } from "./widget-popup";

describe("parseHostOrigin", () => {
  it("accepts https origins", () => {
    expect(parseHostOrigin("https://blog.example", false)).toBe("https://blog.example");
    expect(parseHostOrigin("https://blog.example:8443", false)).toBe("https://blog.example:8443");
  });
  it("rejects wildcard, null, javascript: and junk", () => {
    for (const bad of ["*", "null", "javascript:alert(1)", "data:text/html,x", "", "blob:https://a.com/x", "not a url", null, undefined, 5, {}])
      expect(parseHostOrigin(bad, true)).toBeNull();
  });
  it("rejects http except localhost in dev", () => {
    expect(parseHostOrigin("http://blog.example", true)).toBeNull();
    expect(parseHostOrigin("http://localhost:5173", true)).toBe("http://localhost:5173");
    expect(parseHostOrigin("http://127.0.0.1:5173", true)).toBe("http://127.0.0.1:5173");
    expect(parseHostOrigin("http://localhost:5173", false)).toBeNull();
  });
  it("requires a canonical bare origin (no path, query, credentials, trailing slash)", () => {
    for (const bad of ["https://a.com/", "https://a.com/x", "https://a.com?x=1", "https://u:p@a.com", "https://a.com#x", "HTTPS://A.COM "])
      expect(parseHostOrigin(bad, false)).toBeNull();
  });
});

describe("parseNonce", () => {
  it("accepts url-safe 16..64 chars only", () => {
    expect(parseNonce("abcDEF012345_-xyz9876")).toBe("abcDEF012345_-xyz9876");
    for (const bad of ["short", "a".repeat(65), "has space 1234567890", "<script>aaaaaaaaaaaaaa", null, undefined, 7])
      expect(parseNonce(bad)).toBeNull();
  });
});

describe("resolveWidgetRef", () => {
  it("accepts a numeric id and a Sqids code", () => {
    expect(resolveWidgetRef("42")).toBe(42);
    expect(resolveWidgetRef(encodeChestId(42))).toBe(42);
  });
  it("accepts registry v2 refs (>= 1e9, 10+ digits) as numbers, not as Sqids codes", () => {
    expect(resolveWidgetRef("1000000140")).toBe(1000000140);
    expect(resolveWidgetRef(encodeChestId(1000000140))).toBe(1000000140);
  });
  it("rejects garbage", () => {
    for (const bad of ["", "-1", "1.5", "abc", "../x", "9999999999999999"]) expect(resolveWidgetRef(bad)).toBeNull();
  });
});

describe("buildResult / postResult", () => {
  const nonce = "n".repeat(22);
  it("builds the versioned message", () => {
    expect(buildResult({ status: "claimed", nonce, chestRef: "42", txHash: "ab" })).toEqual({
      type: "loot:claim:result",
      v: 1,
      nonce,
      status: "claimed",
      chestRef: "42",
      txHash: "ab",
    });
  });
  it("posts to the opener with an explicit targetOrigin", () => {
    const opener = { postMessage: vi.fn() };
    const ok = postResult(opener, "https://blog.example", buildResult({ status: "cancelled", nonce, chestRef: "42" }), false);
    expect(ok).toBe(true);
    expect(opener.postMessage).toHaveBeenCalledWith(expect.objectContaining({ status: "cancelled" }), "https://blog.example");
  });
  it("never posts with * or an invalid origin, and never without an opener", () => {
    const opener = { postMessage: vi.fn() };
    const msg = buildResult({ status: "claimed", nonce, chestRef: "42" });
    expect(postResult(opener, "*", msg, false)).toBe(false);
    expect(postResult(opener, "null", msg, false)).toBe(false);
    expect(postResult(opener, "javascript:1", msg, false)).toBe(false);
    expect(postResult(null, "https://blog.example", msg, false)).toBe(false);
    expect(opener.postMessage).not.toHaveBeenCalled();
  });
});
