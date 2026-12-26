import { describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { CHANNEL_SLOT_MS, acquireChannel, channelSecrets, memoryLeaseStore } from "./relay-channels";

const keys = (n: number) => Array.from({ length: n }, () => Keypair.random());
const T0 = 1_800_000_000_000;

describe("channelSecrets", () => {
  it("reads a comma or whitespace separated list on testnet and drops invalid entries", () => {
    const [a, b] = keys(2);
    expect(channelSecrets({ IS_MAINNET: false }, { RELAYER_CHANNEL_SECRETS: `${a.secret()}, nope\n${b.secret()} ` })).toEqual([a.secret(), b.secret()]);
  });
  it("is empty on mainnet even when the variable is set (channels are a testnet path)", () => {
    expect(channelSecrets({ IS_MAINNET: true }, { RELAYER_CHANNEL_SECRETS: keys(1)[0].secret() })).toEqual([]);
  });
  it("is empty when unset, and de-duplicates", () => {
    const [a] = keys(1);
    expect(channelSecrets({ IS_MAINNET: false }, {})).toEqual([]);
    expect(channelSecrets({ IS_MAINNET: false }, { RELAYER_CHANNEL_SECRETS: `${a.secret()},${a.secret()}` })).toEqual([a.secret()]);
  });
});

describe("acquireChannel", () => {
  it("hands every channel out once, then reports busy", async () => {
    const store = memoryLeaseStore();
    const ch = keys(3).map((k) => k.publicKey());
    const got = [];
    for (let i = 0; i < 3; i++) got.push(await acquireChannel({ store, net: "testnet", channels: ch, now: T0, start: 0 }));
    expect(got.map((g) => g?.index).sort()).toEqual([0, 1, 2]);
    expect(await acquireChannel({ store, net: "testnet", channels: ch, now: T0, start: 0 })).toBeNull();
  });

  it("concurrent callers never share a channel", async () => {
    const store = memoryLeaseStore();
    const ch = keys(10).map((k) => k.publicKey());
    const got = await Promise.all(Array.from({ length: 25 }, (_, i) => acquireChannel({ store, net: "testnet", channels: ch, now: T0, start: i })));
    const idx = got.filter(Boolean).map((g) => g!.index);
    expect(idx).toHaveLength(10);
    expect(new Set(idx).size).toBe(10);
  });

  it("a released channel can be leased again", async () => {
    const store = memoryLeaseStore();
    const ch = keys(1).map((k) => k.publicKey());
    const a = await acquireChannel({ store, net: "testnet", channels: ch, now: T0 });
    expect(a).not.toBeNull();
    await a!.release();
    expect(await acquireChannel({ store, net: "testnet", channels: ch, now: T0 })).not.toBeNull();
  });

  it("a lease taken at the end of a slot still blocks the next slot, and expires after it", async () => {
    const store = memoryLeaseStore();
    const ch = keys(1).map((k) => k.publicKey());
    const end = Math.ceil(T0 / CHANNEL_SLOT_MS) * CHANNEL_SLOT_MS - 1; // last ms of a slot
    expect(await acquireChannel({ store, net: "testnet", channels: ch, now: end })).not.toBeNull(); // never released (crash)
    expect(await acquireChannel({ store, net: "testnet", channels: ch, now: end + 2 })).toBeNull();
    expect(await acquireChannel({ store, net: "testnet", channels: ch, now: end + 2 + CHANNEL_SLOT_MS })).not.toBeNull();
  });

  it("a store error on one channel skips it; with no channels it is null", async () => {
    const store = memoryLeaseStore();
    const ch = keys(2).map((k) => k.publicKey());
    const flaky = { ...store, addOnce: async (k: string) => (k.includes(ch[0]) ? Promise.reject(new Error("blob down")) : store.addOnce(k)) };
    expect((await acquireChannel({ store: flaky, net: "testnet", channels: ch, now: T0, start: 0 }))?.index).toBe(1);
    expect(await acquireChannel({ store, net: "testnet", channels: [], now: T0 })).toBeNull();
  });
});
