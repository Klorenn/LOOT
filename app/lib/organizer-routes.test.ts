import { beforeEach, describe, expect, it, vi } from "vitest";
import { StrKey } from "@stellar/stellar-sdk";

const conf = { net: "testnet", IS_MAINNET: false };
vi.mock("@/lib/cfg", () => ({ cfg: async () => conf }));

const markers = new Set<string>();
let storeDown = false;
vi.mock("@/lib/persistent-limit", async (orig) => ({
  ...(await orig<typeof import("@/lib/persistent-limit")>()),
  blobMarkerStore: {
    async add(k: string) {
      if (storeDown) throw new Error("down");
      markers.add(k);
      return k;
    },
    async count(prefix: string, upTo: number) {
      return Math.min([...markers].filter((k) => k.startsWith(prefix)).length, upTo);
    },
    async remove(h: string) {
      markers.delete(h);
    },
  },
}));

const lookup = vi.fn();
vi.mock("@/lib/organizer-auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/organizer-auth")>()),
  onchainSignerLookup: (...a: unknown[]) => lookup(...a),
}));

import { POST as challengePOST } from "@/app/api/organizer/challenge/route";
import { DELETE, GET, POST as sessionPOST } from "@/app/api/organizer/session/route";
import { EVENT_LIMITS } from "@/lib/event-limits";
import { SESSION_COOKIE } from "@/lib/organizer-auth";

const SECRET = "s".repeat(40);
const CONTRACT = StrKey.encodeContract(Buffer.alloc(32, 3));
const req = (path: string, init: { method?: string; body?: unknown; ip?: string; cookie?: string; ct?: string | null; origin?: string | null } = {}) => {
  const headers = new Headers({ "x-forwarded-for": init.ip ?? "9.9.9.9", host: "localhost:3000" });
  if (init.cookie) headers.set("cookie", init.cookie);
  if ((init.method ?? "POST") !== "GET") {
    const ct = init.ct === undefined ? "application/json" : init.ct;
    const origin = init.origin === undefined ? "http://localhost:3000" : init.origin;
    if (ct) headers.set("content-type", ct);
    if (origin) headers.set("origin", origin);
  }
  return new Request(`http://localhost:3000${path}`, {
    method: init.method ?? "POST",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  }) as never;
};

beforeEach(() => {
  conf.net = "testnet";
  conf.IS_MAINNET = false;
  process.env.ORGANIZER_SESSION_SECRET = SECRET;
  markers.clear();
  storeDown = false;
  lookup.mockReset();
});

describe("mainnet gate: every organizer route is a 404", () => {
  beforeEach(() => {
    conf.net = "mainnet";
    conf.IS_MAINNET = true;
  });
  it("challenge", async () => expect((await challengePOST(req("/api/organizer/challenge"))).status).toBe(404));
  it("session POST", async () => expect((await sessionPOST(req("/api/organizer/session", { body: {} }))).status).toBe(404));
  it("session GET", async () => expect((await GET(req("/api/organizer/session", { method: "GET" }))).status).toBe(404));
  it("session DELETE", async () => expect((await DELETE(req("/api/organizer/session", { method: "DELETE" }))).status).toBe(404));
});

describe("POST /api/organizer/challenge", () => {
  it("issues a challenge, no-store", async () => {
    const res = await challengePOST(req("/api/organizer/challenge"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const j = await res.json();
    expect(typeof j.challenge).toBe("string");
    expect(j.rpId).toBe("localhost");
    expect(j.expiresAt).toBeGreaterThan(Date.now());
  });
  it("fails closed (503) without the session secret", async () => {
    delete process.env.ORGANIZER_SESSION_SECRET;
    expect((await challengePOST(req("/api/organizer/challenge"))).status).toBe(503);
  });
  it("is rate limited per IP (429), other IPs unaffected", async () => {
    for (let n = 0; n < EVENT_LIMITS.newPerIpPerMin; n++) {
      expect((await challengePOST(req("/api/organizer/challenge", { ip: "1.1.1.1" }))).status).toBe(200);
    }
    const denied = await challengePOST(req("/api/organizer/challenge", { ip: "1.1.1.1" }));
    expect(denied.status).toBe(429);
    expect((await challengePOST(req("/api/organizer/challenge", { ip: "2.2.2.2" }))).status).toBe(200);
  });
  it("503 when the rate-limit store is down", async () => {
    storeDown = true;
    expect((await challengePOST(req("/api/organizer/challenge"))).status).toBe(503);
  });
});

describe("/api/organizer/session", () => {
  it("POST with garbage is a 400/401, never a cookie", async () => {
    const res = await sessionPOST(req("/api/organizer/session", { body: { nope: 1 } }));
    expect([400, 401]).toContain(res.status);
    expect(res.headers.get("set-cookie")).toBeNull();
  });
  it("POST with invalid JSON is 400", async () => {
    const r = new Request("http://localhost:3000/api/organizer/session", {
      method: "POST",
      headers: { host: "localhost:3000", "content-type": "application/json", origin: "http://localhost:3000" },
      body: "{",
    });
    expect((await sessionPOST(r as never)).status).toBe(400);
  });
  it("POST fails closed (503) without the secret", async () => {
    delete process.env.ORGANIZER_SESSION_SECRET;
    expect((await sessionPOST(req("/api/organizer/session", { body: { contractId: CONTRACT } }))).status).toBe(503);
  });
  it("POST with a forged challenge is 401 and the signer lookup is never reached", async () => {
    const res = await sessionPOST(
      req("/api/organizer/session", {
        body: { contractId: CONTRACT, keyId: "AAAA", challenge: "AAAA", response: { authenticatorData: "", clientDataJSON: "", signature: "" } },
      }),
    );
    expect(res.status).toBe(401);
    expect(lookup).not.toHaveBeenCalled();
  });
  it("GET without a cookie is 401", async () => {
    expect((await GET(req("/api/organizer/session", { method: "GET" }))).status).toBe(401);
  });
  it("DELETE clears the cookie with the same strict attributes", async () => {
    const res = await DELETE(req("/api/organizer/session", { method: "DELETE" }));
    expect(res.status).toBe(200);
    const sc = (res.headers.get("set-cookie") ?? "").toLowerCase();
    expect(sc).toContain(`${SESSION_COOKIE}=;`);
    expect(sc).toContain("httponly");
    expect(sc).toContain("secure");
    expect(sc).toContain("samesite=strict");
    expect(sc).toMatch(/max-age=0|expires=thu, 01 jan 1970/);
  });
});

describe("login CSRF: JSON content type and same Origin are required on every state-changing call", () => {
  const cases: Array<[string, () => Promise<Response>, (o: { ct?: string | null; origin?: string | null }) => unknown]> = [
    ["challenge POST", () => Promise.resolve(new Response()), (o) => challengePOST(req("/api/organizer/challenge", o))],
    ["session POST", () => Promise.resolve(new Response()), (o) => sessionPOST(req("/api/organizer/session", { body: {}, ...o }))],
    ["session DELETE", () => Promise.resolve(new Response()), (o) => DELETE(req("/api/organizer/session", { method: "DELETE", ...o }))],
  ];
  for (const [name, , call] of cases) {
    it(`${name}: cross-site text/plain form post is 403`, async () => {
      const res = (await call({ ct: "text/plain", origin: "https://evil.example" })) as Response;
      expect(res.status).toBe(403);
      expect(res.headers.get("set-cookie")).toBeNull();
    });
    it(`${name}: right Origin but form content type is 403`, async () => {
      expect(((await call({ ct: "application/x-www-form-urlencoded" })) as Response).status).toBe(403);
    });
    it(`${name}: JSON from another origin is 403`, async () => {
      expect(((await call({ origin: "https://evil.example" })) as Response).status).toBe(403);
    });
    it(`${name}: missing Origin is 403`, async () => {
      expect(((await call({ origin: null })) as Response).status).toBe(403);
    });
  }
  it("a JSON same-origin DELETE still works", async () => {
    expect((await DELETE(req("/api/organizer/session", { method: "DELETE" }))).status).toBe(200);
  });
});
