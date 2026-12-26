import { beforeEach, describe, expect, it, vi } from "vitest";
import { memoryKv } from "./event-kv";
import { eventKey } from "./event-crypto";
import { eventStore, kvLimitStore, type EventStore } from "./event-store";
import { ATTEMPT_EXPIRES_MS, createEvent, createEventChest, fundingBuffer, openSecrets, type CreateStatus, type EventChain } from "./event-create";
import type { EventInput } from "./event-plan";

const XLM = BigInt(10_000_000);
const key = eventKey({ EVENT_KEY_SECRET: "k".repeat(40) });
const NOW = Date.UTC(2026, 11, 22, 10);
const input = (n = 2): EventInput => ({
  title: "Meetup",
  deadline: 1_900_000_000,
  chests: Array.from({ length: n }, (_, i) => ({ question: `Q${i}`, fingerprintHex: i.toString(16).padStart(64, "0"), salt: String(100 + i), prizeStroops: XLM, places: 2 })),
});

function fakeChain() {
  const status = new Map<string, CreateStatus>();
  let n = 0;
  const sent: string[] = [];
  const chain: EventChain & { status: typeof status; sent: string[]; fundFails: boolean; submitFails: boolean; land: boolean } = {
    status,
    sent,
    fundFails: false,
    submitFails: false,
    land: true,
    newAccount: () => ({ publicKey: "GEVENT", secret: "SEVENTSECRET" }),
    fund: vi.fn(async () => {
      if (chain.fundFails) throw new Error("no funds");
      return { hash: "FUND" };
    }),
    prepareCreate: vi.fn(async (a: { secret: string }) => {
      expect(a.secret).toBe("SEVENTSECRET");
      const hash = `TX${++n}`;
      return {
        hash,
        submit: async () => {
          if (chain.submitFails) throw new Error("txBadSeq");
          sent.push(hash);
          if (chain.land) status.set(hash, { status: "SUCCESS", chestId: 40 + n });
        },
      };
    }),
    createStatus: async (h) => status.get(h) ?? { status: "NOT_FOUND" },
  };
  return chain;
}

let kv: ReturnType<typeof memoryKv>;
let store: EventStore;
let limits: ReturnType<typeof kvLimitStore>;
let chain: ReturnType<typeof fakeChain>;
const make = (over: Partial<Parameters<typeof createEvent>[0]> = {}) =>
  createEvent({ store, limits, chain, key, organizer: "CORG", input: input(), totalStroops: BigInt(4) * XLM, code: "aaaaaaaaaa", now: NOW, ...over });

beforeEach(() => {
  kv = memoryKv();
  store = eventStore(kv);
  limits = kvLimitStore(kv);
  chain = fakeChain();
});

describe("createEvent", () => {
  it("funds the event account with prizes + buffer and stores the key only sealed", async () => {
    const r = await make();
    expect(r).toEqual({ ok: true, code: "aaaaaaaaaa", account: "GEVENT", fundedStroops: BigInt(4) * XLM + fundingBuffer(2) });
    expect(chain.fund).toHaveBeenCalledWith("GEVENT", BigInt(4) * XLM + fundingBuffer(2));
    const all = [...kv.dump().values()].join("\n");
    expect(all).not.toContain("SEVENTSECRET");
    const e = (await store.getEvent("aaaaaaaaaa"))!;
    expect(openSecrets(key, e)).toEqual({ secret: "SEVENTSECRET", salts: ["100", "101"] });
    expect(JSON.stringify(e.chests)).not.toContain('"salt"');
    expect(await store.getFunded("aaaaaaaaaa")).toEqual({ txHash: "FUND" });
    expect(await limits.outflowOn("2026-12-22")).toBe(BigInt(4) * XLM + fundingBuffer(2));
  });

  it("the record is saved before the money moves", async () => {
    chain.fund = vi.fn(async () => {
      expect(await store.getEvent("aaaaaaaaaa")).not.toBeNull();
      return { hash: "FUND" };
    });
    expect((await make()).ok).toBe(true);
  });

  it("third open event of the same passkey is refused and nothing is funded or reserved", async () => {
    expect((await make({ code: "aaaaaaaaaa" })).ok).toBe(true);
    expect((await make({ code: "bbbbbbbbbb" })).ok).toBe(true);
    const before = await limits.outflowOn("2026-12-22");
    expect(await make({ code: "cccccccccc" })).toEqual({ ok: false, code: "too_many_open_events" });
    expect(chain.fund).toHaveBeenCalledTimes(2);
    expect(await limits.outflowOn("2026-12-22")).toBe(before);
    expect(await store.getEvent("cccccccccc")).toBeNull();
  });

  it("over the pool's daily budget: refused, the open-event slot is given back", async () => {
    await limits.tryAddOutflow("2026-12-22", BigInt(995) * XLM, BigInt(1000) * XLM);
    expect(await make()).toEqual({ ok: false, code: "pool_daily_cap" });
    expect(chain.fund).not.toHaveBeenCalled();
    expect(await store.openCodes("CORG")).toEqual([]);
  });

  it("funding failure rolls everything back: record, slot and budget", async () => {
    chain.fundFails = true;
    expect(await make()).toEqual({ ok: false, code: "funding_failed" });
    expect(await store.getEvent("aaaaaaaaaa")).toBeNull();
    expect(await store.openCodes("CORG")).toEqual([]);
    expect(await limits.outflowOn("2026-12-22")).toBe(BigInt(0));
  });

  it("a code collision never overwrites another event", async () => {
    expect((await make()).ok).toBe(true);
    const r = await make({ organizer: "COTHER" });
    expect(r).toEqual({ ok: false, code: "storage" });
    expect((await store.getEvent("aaaaaaaaaa"))?.organizer).toBe("CORG");
    expect(chain.fund).toHaveBeenCalledTimes(1);
  });
});

describe("createEventChest", () => {
  const publish = vi.fn(async () => undefined);
  let clock = NOW;
  const step = async (index: number, over: Partial<Parameters<typeof createEventChest>[0]> = {}) =>
    createEventChest({
      store, chain, key, event: (await store.getEvent("aaaaaaaaaa"))!, index, now: () => clock, refOf: (id) => 1_000_000_000 + id, publish, sleep: async () => undefined, polls: 3, ...over,
    });
  beforeEach(async () => {
    publish.mockClear();
    clock = NOW;
    await make();
  });

  it("creates the chest from the event account and records it once", async () => {
    const r = await step(0);
    expect(r).toEqual({ ok: true, already: false, ref: 1_000_000_041, txHash: "TX1" });
    expect(chain.prepareCreate).toHaveBeenCalledWith({ secret: "SEVENTSECRET", fingerprintHex: "0".repeat(64), prizeStroops: XLM, places: 2, deadline: 1_900_000_000 });
    expect(publish).toHaveBeenCalledWith(0, { ref: 1_000_000_041, txHash: "TX1" });
  });

  it("is idempotent: asking again sends nothing", async () => {
    await step(0);
    const again = await step(0);
    expect(again).toEqual({ ok: true, already: true, ref: 1_000_000_041, txHash: "TX1" });
    expect(chain.sent).toEqual(["TX1"]);
  });

  it("a request that died after sending is recovered from the recorded attempt, not sent twice", async () => {
    chain.land = false;
    expect(await step(0)).toEqual({ ok: false, code: "pending" }); // sent, never seen within the polls
    chain.status.set("TX1", { status: "SUCCESS", chestId: 77 }); // it landed after all
    expect(await step(0)).toEqual({ ok: true, already: false, ref: 1_000_000_077, txHash: "TX1" });
    expect(chain.sent).toEqual(["TX1"]);
  });

  it("while an unseen attempt can still land nothing new is sent; after it expires a new one is", async () => {
    chain.land = false;
    await step(0);
    clock += ATTEMPT_EXPIRES_MS - 1;
    expect(await step(0)).toEqual({ ok: false, code: "pending" });
    expect(chain.sent).toEqual(["TX1"]);
    clock += 2;
    chain.land = true;
    expect((await step(0)).ok).toBe(true);
    expect(chain.sent).toEqual(["TX1", "TX2"]);
  });

  it("a failed attempt can be retried at once; so can one the network refused on submit", async () => {
    chain.land = false;
    await step(0);
    chain.status.set("TX1", { status: "FAILED" });
    chain.land = true;
    expect((await step(0)).ok).toBe(true);
    chain.submitFails = true;
    expect(await step(1)).toMatchObject({ ok: false, code: "failed" });
    chain.submitFails = false;
    expect((await step(1)).ok).toBe(true);
  });

  it("refuses an index outside the plan and an event that was never funded", async () => {
    expect(await step(2)).toEqual({ ok: false, code: "bad_index" });
    expect(await step(-1)).toEqual({ ok: false, code: "bad_index" });
    await kv.del("event/testnet/e/aaaaaaaaaa/funded.json");
    expect(await step(0)).toEqual({ ok: false, code: "not_funded" });
  });
});
