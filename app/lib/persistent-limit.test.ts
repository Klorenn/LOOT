import { afterEach, describe, expect, it } from "vitest";
import { chestClaimLimit, chestClaimQuota, createSetGate, gateDenial, metaReserveGate, persistentGate, persistentLimits, recordHit, ipKey, type MarkerStore } from "./persistent-limit";

function memStore(opts: { failAfter?: number } = {}): MarkerStore & { keys: Set<string> } {
  const keys = new Set<string>();
  let ops = 0;
  const guard = () => {
    if (opts.failAfter !== undefined && ops++ >= opts.failAfter) throw new Error("store down");
  };
  return {
    keys,
    async add(k) {
      guard();
      keys.add(k);
      return k;
    },
    async count(prefix, upTo) {
      guard();
      return Math.min([...keys].filter((k) => k.startsWith(prefix)).length, upTo);
    },
    async remove(h) {
      keys.delete(h);
    },
  };
}

const base = { net: "mainnet", mainnet: true, scope: "claim" as const, ip: "1.2.3.4", now: 1_700_000_000_000 };
afterEach(() => {
  delete process.env.RELAY_PERSIST_CLAIM_GLOBAL_PER_MIN_MAINNET;
  delete process.env.RELAY_DEPLOY_PER_IP_PER_DAY_MAINNET;
});

describe("recordHit", () => {
  it("allows up to the limit and denies the next, leaving no stray marker", async () => {
    const s = memStore();
    for (let i = 0; i < 3; i++) expect((await recordHit(s, "p/", 3)).ok).toBe(true);
    expect((await recordHit(s, "p/", 3)).ok).toBe(false);
    expect(s.keys.size).toBe(3);
  });
  it("release gives the slot back", async () => {
    const s = memStore();
    const r = await recordHit(s, "p/", 1);
    expect(r.ok && (await r.release())).toBeUndefined();
    expect((await recordHit(s, "p/", 1)).ok).toBe(true);
  });
});

describe("persistentGate", () => {
  it("enforces the global per-minute limit across 'instances' sharing the store", async () => {
    process.env.RELAY_PERSIST_CLAIM_GLOBAL_PER_MIN_MAINNET = "2";
    const s = memStore();
    expect((await persistentGate({ ...base, store: s })).ok).toBe(true);
    expect((await persistentGate({ ...base, store: s, ip: "9.9.9.9" })).ok).toBe(true);
    const r = await persistentGate({ ...base, store: s, ip: "8.8.8.8" });
    expect(r).toEqual({ ok: false, reason: "global" });
  });
  it("a new minute is a new bucket", async () => {
    process.env.RELAY_PERSIST_CLAIM_GLOBAL_PER_MIN_MAINNET = "1";
    const s = memStore();
    expect((await persistentGate({ ...base, store: s })).ok).toBe(true);
    expect((await persistentGate({ ...base, store: s })).ok).toBe(false);
    expect((await persistentGate({ ...base, store: s, now: base.now + 61_000 })).ok).toBe(true);
  });
  it("limits wallet deploys per IP per day and frees the global slot when denied", async () => {
    process.env.RELAY_DEPLOY_PER_IP_PER_DAY_MAINNET = "1";
    const s = memStore();
    const d = { ...base, store: s, scope: "passkey-send" as const, deploy: true };
    expect((await persistentGate(d)).ok).toBe(true);
    expect(await persistentGate(d)).toEqual({ ok: false, reason: "deploy_ip" });
    // a different IP still passes; the denied attempt left no markers behind
    expect((await persistentGate({ ...d, ip: "5.5.5.5" })).ok).toBe(true);
    expect([...s.keys].filter((k) => k.includes("/deploy/g/")).length).toBe(2);
  });
  it("does not store raw IPs", async () => {
    const s = memStore();
    await persistentGate({ ...base, store: s, scope: "passkey-send", deploy: true });
    expect([...s.keys].join(" ")).not.toContain("1.2.3.4");
    expect(ipKey("1.2.3.4")).toHaveLength(16);
  });
  it("mainnet fails closed when the store errors", async () => {
    expect(await persistentGate({ ...base, store: memStore({ failAfter: 0 }) })).toEqual({ ok: false, reason: "unavailable" });
  });
  it("testnet also fails closed when the store errors (503 rate_limit_unavailable)", async () => {
    const r = await persistentGate({ ...base, net: "testnet", mainnet: false, store: memStore({ failAfter: 0 }) });
    expect(r).toEqual({ ok: false, reason: "unavailable" });
    expect(gateDenial("unavailable")).toMatchObject({ status: 503, body: { code: "rate_limit_unavailable" } });
  });
  it("testnet deploy limits: 3 per IP per day, 50 per day overall", () => {
    expect(persistentLimits(false, "passkey-send")).toMatchObject({ deployPerIpPerDay: 3, deployGlobalPerDay: 50 });
  });
  it("maps denial reasons to safe statuses", () => {
    expect(gateDenial("unavailable").status).toBe(503);
    expect(gateDenial("deploy_ip").body.code).toBe("deploy_limit");
    expect(gateDenial("global")).toMatchObject({ status: 429, retryAfter: "60" });
  });
  it("mainnet defaults are unchanged", () => {
    expect(persistentLimits(true, "claim")).toMatchObject({ globalPerMin: 120, deployPerIpPerDay: 3, deployGlobalPerDay: 60 });
  });
});

describe("keyed daily gates (create_set per creator, sponsored claims per chest, meta reserve per IP)", () => {
  const T = 1_700_000_000_000;
  const A = "GAKD2FSFFNLBVTUB4JHFYVUUMTKKEEJO2TG77BHV2KCZTDPUB64JU7E2";
  const B = "GBAYZE36B7N2JDHQXTCFB2ZZTGIQBNBLL5O7NACID5HPZLEIJW5KGNYW";
  afterEach(() => {
    delete process.env.RELAY_CREATE_SET_PER_CREATOR_PER_DAY_MAINNET;
    delete process.env.RELAY_CLAIMS_PER_CHEST_PER_DAY_MAINNET;
    delete process.env.META_RESERVE_PER_IP_PER_DAY_MAINNET;
  });
  it("create_set: per creator per day, other creators and the next day are independent", async () => {
    process.env.RELAY_CREATE_SET_PER_CREATOR_PER_DAY_MAINNET = "2";
    const s = memStore();
    const g = (creator: string, now = T) => createSetGate({ store: s, net: "mainnet", creator, now });
    expect((await g(A)).ok).toBe(true);
    expect((await g(A)).ok).toBe(true);
    expect(await g(A)).toEqual({ ok: false, reason: "set_creator" });
    expect((await g(B)).ok).toBe(true);
    expect((await g(A, T + 86_400_000)).ok).toBe(true);
  });
  it("create_set default limit is 20 per creator per day", async () => {
    const s = memStore();
    for (let i = 0; i < 20; i++) expect((await createSetGate({ store: s, net: "mainnet", creator: A, now: T })).ok).toBe(true);
    expect((await createSetGate({ store: s, net: "mainnet", creator: A, now: T })).ok).toBe(false);
  });
  it("sponsored claims per chest per day: default 100, env-configurable, per chest", async () => {
    process.env.RELAY_CLAIMS_PER_CHEST_PER_DAY_MAINNET = "3";
    const s = memStore();
    const g = (ref: number) => chestClaimQuota({ store: s, net: "mainnet", ref, now: T });
    for (let i = 0; i < 3; i++) expect((await g(1_000_000_021)).ok).toBe(true);
    expect(await g(1_000_000_021)).toEqual({ ok: false, reason: "chest_quota" });
    expect((await g(1_000_000_022)).ok).toBe(true);
    delete process.env.RELAY_CLAIMS_PER_CHEST_PER_DAY_MAINNET;
    expect(chestClaimLimit()).toBe(100);
  });
  it("meta reserve per IP per day (default 30)", async () => {
    process.env.META_RESERVE_PER_IP_PER_DAY_MAINNET = "1";
    const s = memStore();
    expect((await metaReserveGate({ store: s, net: "mainnet", ip: "1.1.1.1", now: T })).ok).toBe(true);
    expect(await metaReserveGate({ store: s, net: "mainnet", ip: "1.1.1.1", now: T })).toEqual({ ok: false, reason: "meta_ip" });
    expect((await metaReserveGate({ store: s, net: "mainnet", ip: "2.2.2.2", now: T })).ok).toBe(true);
  });
  it("fail closed when the store errors", async () => {
    expect(await createSetGate({ store: memStore({ failAfter: 0 }), net: "mainnet", creator: A, now: T })).toEqual({ ok: false, reason: "unavailable" });
    expect(await chestClaimQuota({ store: memStore({ failAfter: 0 }), net: "mainnet", ref: 5, now: T })).toEqual({ ok: false, reason: "unavailable" });
  });
  it("denials map to safe statuses", () => {
    expect(gateDenial("set_creator")).toMatchObject({ status: 429, body: { code: "set_limit" } });
    expect(gateDenial("chest_quota")).toMatchObject({ status: 429, body: { code: "chest_claim_quota" } });
    expect(gateDenial("meta_ip")).toMatchObject({ status: 429, body: { code: "meta_limit" } });
  });
});
