import { NextResponse } from "next/server";
import { cfg } from "./cfg";
import { eventChain, poolSecret } from "./event-chain";
import { EventKeyNotConfigured, eventKey } from "./event-crypto";
import { eventNewIpGate } from "./event-limits";
import { eventKv, type Kv } from "./event-kv";
import { eventStore, type EventChestResult, type EventRecord } from "./event-store";
import { stroopsToXlm } from "./event-plan";
import { saveChestMeta } from "./chest-store";
import { encodeChestId } from "./chest-code";
import { KDF_ARGON2ID_V1 } from "./kdf-tag";
import type { MarkerStore } from "./persistent-limit";
import { pickRpcUrl } from "./rpc";

/** Wiring shared by the event routes (testnet only; every route calls eventModeGate / requireOrganizer first). */
export const NO_STORE = { "cache-control": "no-store" };
export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => NextResponse.json(body, { status, headers: { ...NO_STORE, ...headers } });

/** The persistent per-IP limiter over the event store (works on the local file store too). */
export function kvMarkerStore(kv: Kv): MarkerStore {
  return {
    async add(key) {
      await kv.put(key, 1);
      return key;
    },
    count: async (prefix, upTo) => (await kv.keys(prefix, upTo)).length,
    remove: (handle) => kv.del(handle),
  };
}

export async function ipGate(ip: string): Promise<NextResponse | null> {
  let g: Awaited<ReturnType<typeof eventNewIpGate>>;
  try {
    g = await eventNewIpGate({ store: kvMarkerStore(eventKv()), ip });
  } catch {
    g = { ok: false, reason: "unavailable" };
  }
  if (g.ok) return null;
  return g.reason === "unavailable"
    ? json({ error: "temporarily unavailable", code: "rate_limit_unavailable" }, 503)
    : json({ error: "too many requests", code: "rate_limited" }, 429, { "retry-after": "60" });
}

/** Store + key, or a 503 when the deployment is not configured for events (fail closed). */
export function eventBackend(): { store: ReturnType<typeof eventStore>; kv: Kv; key: Buffer } | NextResponse {
  try {
    const kv = eventKv();
    return { store: eventStore(kv), kv, key: eventKey() };
  } catch (e) {
    const code = e instanceof EventKeyNotConfigured ? "not_configured" : "storage_unavailable";
    return json({ error: "event mode is not configured on this deployment", code }, 503);
  }
}

export async function chainForRequest() {
  const c = await cfg();
  if (c.IS_MAINNET || !c.REGISTRY_V2.chest) throw new Error("event mode needs the testnet registry v2");
  return eventChain({
    rpcUrl: await pickRpcUrl(),
    passphrase: c.NETWORK.passphrase,
    registry: c.REGISTRY_V2.chest,
    token: c.XLM_SAC,
    friendbotUrl: c.NETWORK.friendbotUrl ?? "",
    poolSecret: poolSecret(c),
  });
}

/** Public chest metadata for the chest page: private chest (no salt stored), argon2id answers. */
export async function publishChestMeta(event: EventRecord, index: number, r: EventChestResult): Promise<void> {
  const p = event.chests[index];
  await saveChestMeta({
    id: r.ref,
    question: p.question,
    ...(p.hint ? { hint: p.hint } : {}),
    kdf: KDF_ARGON2ID_V1,
    listed: false,
    fingerprintHex: p.fingerprintHex,
    prize: Number(stroopsToXlm(BigInt(p.prizeStroops))),
    maxClaims: p.places,
    creator: event.account,
    txHash: r.txHash,
    createdAt: new Date().toISOString(),
  });
}

/** What anyone with the event link may see. No salts, no key, no organizer address. */
export function publicEventView(e: EventRecord, chests: (EventChestResult | null)[]) {
  return {
    code: e.code,
    title: e.title,
    deadline: e.deadline,
    totalXlm: stroopsToXlm(BigInt(e.totalStroops)),
    chests: e.chests.map((c, i) => ({
      index: i,
      question: c.question,
      prizeXlm: stroopsToXlm(BigInt(c.prizeStroops)),
      places: c.places,
      chestCode: chests[i] ? encodeChestId(chests[i]!.ref) : null,
    })),
  };
}
