import { beforeEach, describe, expect, it, vi } from "vitest";
import { StrKey } from "@stellar/stellar-sdk";

const conf = {
  net: "testnet",
  IS_MAINNET: false,
  NETWORK: { passphrase: "Test SDF Network ; September 2015", friendbotUrl: "http://fb" },
  REGISTRY_V2: { chest: StrKey.encodeContract(Buffer.alloc(32, 5)) },
  XLM_SAC: StrKey.encodeContract(Buffer.alloc(32, 6)),
};
vi.mock("@/lib/cfg", () => ({ cfg: async () => conf }));
vi.mock("@/lib/rpc", () => ({ pickRpcUrl: async () => "http://rpc" }));

const lookup = vi.fn();
vi.mock("@/lib/organizer-auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/organizer-auth")>()),
  onchainSignerLookup: (...a: unknown[]) => lookup(...a),
}));

import { memoryKv } from "@/lib/event-kv";
let kv = memoryKv();
vi.mock("@/lib/event-kv", async (orig) => ({ ...(await orig<typeof import("@/lib/event-kv")>()), eventKv: () => kv }));

const published: unknown[] = [];
vi.mock("@/lib/chest-store", () => ({ saveChestMeta: async (m: unknown) => (published.push(m), m) }));

let chestId = 100;
const funded: [string, bigint][] = [];
vi.mock("@/lib/event-chain", () => ({
  poolSecret: () => undefined,
  eventChain: () => ({
    newAccount: () => ({ publicKey: "GEVENTACCOUNT", secret: "SEVENTSECRETVALUE" }),
    fund: async (d: string, s: bigint) => (funded.push([d, s]), { hash: "FUNDHASH" }),
    prepareCreate: async () => ({ hash: `TX${chestId + 1}`, submit: async () => undefined }),
    createStatus: async () => ({ status: "SUCCESS", chestId: ++chestId }),
  }),
}));

import { GET as listGET, POST as createPOST } from "@/app/api/event/route";
import { GET as eventGET } from "@/app/api/event/[code]/route";
import { POST as chestPOST } from "@/app/api/event/[code]/chests/route";
import { GET as sheetGET } from "@/app/api/event/[code]/sheet/route";
import { SESSION_COOKIE, readSecret, signSession } from "@/lib/organizer-auth";
import { encodeChestId } from "@/lib/chest-code";

const ALICE = StrKey.encodeContract(Buffer.alloc(32, 1));
const BOB = StrKey.encodeContract(Buffer.alloc(32, 2));
const cookieFor = (organizer: string) => `${SESSION_COOKIE}=${signSession({ secret: readSecret(), organizer, keyId: "a2V5", now: Date.now() })}`;
const req = (path: string, init: { method?: string; body?: unknown; cookie?: string; origin?: string | null; ip?: string } = {}) => {
  const method = init.method ?? "POST";
  const headers = new Headers({ "x-forwarded-for": init.ip ?? "9.9.9.9", host: "localhost:3000" });
  if (init.cookie) headers.set("cookie", init.cookie);
  if (method !== "GET") {
    headers.set("content-type", "application/json");
    if (init.origin !== null) headers.set("origin", init.origin ?? "http://localhost:3000");
  }
  return new Request(`http://localhost:3000${path}`, { method, headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) }) as never;
};
const ctx = (code: string) => ({ params: Promise.resolve({ code }) });
const plan = (n = 2) => ({
  title: "Stellar meetup",
  deadline: Math.floor(Date.now() / 1000) + 3600,
  chests: Array.from({ length: n }, (_, i) => ({ question: `Question ${i + 1}`, fingerprintHex: (i + 1).toString(16).padStart(64, "0"), salt: String(5000 + i), prize: "0.5", places: 3 })),
});
const create = async (who = ALICE, body: unknown = plan()) => createPOST(req("/api/event", { body, cookie: cookieFor(who) }));

beforeEach(() => {
  conf.net = "testnet";
  conf.IS_MAINNET = false;
  process.env.ORGANIZER_SESSION_SECRET = "s".repeat(40);
  process.env.EVENT_KEY_SECRET = "e".repeat(40);
  kv = memoryKv();
  lookup.mockReset().mockResolvedValue(true);
  funded.length = 0;
  published.length = 0;
  chestId = 100;
});

describe("POST /api/event", () => {
  it("creates the event, funds its account and stores no secret or answer in the clear", async () => {
    const res = await create();
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j).toMatchObject({ account: "GEVENTACCOUNT", chests: 2 });
    expect(j.code).toMatch(/^[a-z2-9]{10}$/);
    expect(funded).toEqual([["GEVENTACCOUNT", BigInt(30_000_000) + BigInt(40_000_000)]]); // 3 XLM of prizes + 3 + 2×0.5 buffer
    const stored = [...kv.dump().values()].join("\n");
    expect(stored).not.toContain("SEVENTSECRETVALUE");
    expect(stored).not.toContain('"5000"');
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("is refused off testnet (404), without a session (401), cross-site (403) and when the passkey was revoked (401)", async () => {
    expect((await createPOST(req("/api/event", { body: plan() }))).status).toBe(401);
    expect((await createPOST(req("/api/event", { body: plan(), cookie: cookieFor(ALICE), origin: "https://evil.example" }))).status).toBe(403);
    lookup.mockResolvedValue(false);
    expect((await create()).status).toBe(401);
    lookup.mockResolvedValue(true);
    conf.IS_MAINNET = true;
    conf.net = "mainnet";
    expect((await create()).status).toBe(404);
    expect(funded).toEqual([]);
  });

  it("refuses 21 chests, more than 200 XLM, and a third open event", async () => {
    expect((await create(ALICE, plan(21))).status).toBe(400);
    const big = { ...plan(5), chests: plan(5).chests.map((c) => ({ ...c, prize: "50", places: 1 })) };
    const r = await create(ALICE, big);
    expect(r.status).toBe(400);
    expect((await r.json()).code).toBe("over_total_xlm");
    expect((await create()).status).toBe(200);
    expect((await create()).status).toBe(200);
    const third = await create();
    expect(third.status).toBe(409);
    expect((await third.json()).code).toBe("too_many_open_events");
    expect((await create(BOB)).status).toBe(200); // another passkey is not affected
    expect(funded).toHaveLength(3);
  });

  it("an event past its deadline stops counting as open", async () => {
    const first = (await (await create()).json()).code as string;
    expect((await create()).status).toBe(200);
    expect((await create()).status).toBe(409);
    const key = `event/testnet/e/${first}/event.json`;
    const rec = (await kv.get<{ deadline: number }>(key))!;
    await kv.put(key, { ...rec, deadline: Math.floor(Date.now() / 1000) - 5 });
    expect((await create()).status).toBe(200);
    expect((await (await listGET(req("/api/event", { method: "GET", cookie: cookieFor(ALICE) }))).json()).events).toHaveLength(2);
  });

  it("without EVENT_KEY_SECRET nothing is created (503)", async () => {
    delete process.env.EVENT_KEY_SECRET;
    expect((await create()).status).toBe(503);
    expect(funded).toEqual([]);
  });

  it("the per-IP limit applies", async () => {
    let last = 200;
    for (let i = 0; i < 21; i++) last = (await createPOST(req("/api/event", { body: { nope: 1 }, cookie: cookieFor(ALICE), ip: "7.7.7.7" }))).status;
    expect(last).toBe(429);
  });
});

describe("event chests, sheet and public view", () => {
  const made = async () => (await (await create()).json()).code as string;

  it("only the owner can create chests; each is created once and published as a private argon2id chest", async () => {
    const code = await made();
    const notOwner = await chestPOST(req(`/api/event/${code}/chests`, { body: { index: 0 }, cookie: cookieFor(BOB) }), ctx(code));
    expect(notOwner.status).toBe(404);
    expect(chestId).toBe(100);
    const r = await chestPOST(req(`/api/event/${code}/chests`, { body: { index: 0 }, cookie: cookieFor(ALICE) }), ctx(code));
    expect(await r.json()).toEqual({ index: 0, chestCode: encodeChestId(1_000_000_101), txHash: "TX101", already: false });
    const again = await chestPOST(req(`/api/event/${code}/chests`, { body: { index: 0 }, cookie: cookieFor(ALICE) }), ctx(code));
    expect((await again.json()).already).toBe(true);
    expect(chestId).toBe(101);
    expect(published[0]).toMatchObject({ id: 1_000_000_101, question: "Question 1", kdf: "argon2id-v1", listed: false, prize: 0.5, maxClaims: 3, creator: "GEVENTACCOUNT" });
    expect(published[0]).not.toHaveProperty("salt");
    expect((await chestPOST(req(`/api/event/${code}/chests`, { body: { index: 9 }, cookie: cookieFor(ALICE) }), ctx(code))).status).toBe(400);
    expect((await chestPOST(req(`/api/event/${code}/chests`, { body: { index: 1 } }), ctx(code))).status).toBe(401);
  });

  it("the public view has no salts, key, account or organizer; the sheet gives salts to the owner only", async () => {
    const code = await made();
    await chestPOST(req(`/api/event/${code}/chests`, { body: { index: 0 }, cookie: cookieFor(ALICE) }), ctx(code));
    const pub = await eventGET(req(`/api/event/${code}`, { method: "GET" }), ctx(code));
    const text = JSON.stringify(await pub.json());
    expect(text).toContain("Stellar meetup");
    expect(text).toContain(encodeChestId(1_000_000_101));
    for (const secret of ["5000", "5001", "GEVENTACCOUNT", ALICE, "sealed", "fingerprint"]) expect(text).not.toContain(secret);

    const sheet = await sheetGET(req(`/api/event/${code}/sheet`, { method: "GET", cookie: cookieFor(ALICE) }), ctx(code));
    const s = await sheet.json();
    expect(s.chests.map((c: { salt: string }) => c.salt)).toEqual(["5000", "5001"]);
    expect(JSON.stringify(s)).not.toContain("SEVENTSECRETVALUE");
    expect((await sheetGET(req(`/api/event/${code}/sheet`, { method: "GET", cookie: cookieFor(BOB) }), ctx(code))).status).toBe(404);
    expect((await sheetGET(req(`/api/event/${code}/sheet`, { method: "GET" }), ctx(code))).status).toBe(401);
    lookup.mockResolvedValue(false);
    expect((await sheetGET(req(`/api/event/${code}/sheet`, { method: "GET", cookie: cookieFor(ALICE) }), ctx(code))).status).toBe(401);
  });

  it("unknown codes are 404 and everything is 404 off testnet", async () => {
    const code = await made();
    expect((await eventGET(req("/api/event/zzzzzzzzzz", { method: "GET" }), ctx("zzzzzzzzzz"))).status).toBe(404);
    expect((await eventGET(req("/api/event/x", { method: "GET" }), ctx("../etc"))).status).toBe(404);
    conf.IS_MAINNET = true;
    conf.net = "mainnet";
    expect((await eventGET(req(`/api/event/${code}`, { method: "GET" }), ctx(code))).status).toBe(404);
    expect((await sheetGET(req(`/api/event/${code}/sheet`, { method: "GET", cookie: cookieFor(ALICE) }), ctx(code))).status).toBe(404);
    expect((await listGET(req("/api/event", { method: "GET", cookie: cookieFor(ALICE) }))).status).toBe(404);
  });

  it("the organizer's list shows only their open events", async () => {
    await made();
    await create(BOB);
    const mine = await (await listGET(req("/api/event", { method: "GET", cookie: cookieFor(ALICE) }))).json();
    expect(mine.events).toHaveLength(1);
  });
});
