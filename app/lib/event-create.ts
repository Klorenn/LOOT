import { EVENT_LIMITS, reservePoolOutflow, utcDay, type LimitStore } from "./event-limits";
import { open, seal } from "./event-crypto";
import type { EventInput } from "./event-plan";
import type { EventChestResult, EventRecord, EventStore } from "./event-store";

/**
 * Creating an event (testnet only), without any network or clock of its own: the chain, the stores and `now` are
 * injected so every branch is testable. Two steps, because a Soroban transaction holds one contract call and a
 * serverless request should not wait for 20 ledgers:
 *   1. `createEvent`: take the limits, save the record (with the sealed event key) and fund the event account;
 *   2. `createEventChest`: one call per chest, idempotent and safe to retry.
 */
const XLM = BigInt(10_000_000);
/** On top of the prizes: the account's base reserve plus room for the create_chest fees (returned by close-all). */
export const fundingBuffer = (chests: number): bigint => BigInt(3) * XLM + BigInt(chests) * (XLM / BigInt(2));

export type CreateStatus = { status: "SUCCESS"; chestId: number } | { status: "FAILED" } | { status: "NOT_FOUND" };
export interface EventChain {
  /** New keypair for the event account. */
  newAccount(): { publicKey: string; secret: string };
  /** Creates and funds `dest` with `stroops`. Resolves only when confirmed; throws when it definitely did not happen. */
  fund(dest: string, stroops: bigint): Promise<{ hash: string }>;
  /** Builds and signs create_chest from the event account. Nothing is sent until `submit`. */
  prepareCreate(i: { secret: string; fingerprintHex: string; prizeStroops: bigint; places: number; deadline: number }): Promise<{ hash: string; submit: () => Promise<void> }>;
  createStatus(hash: string): Promise<CreateStatus>;
}

export type CreateEventFail = { ok: false; code: "too_many_open_events" | "pool_daily_cap" | "funding_failed" | "invalid_plan" | "storage" };

export async function createEvent(i: {
  store: EventStore;
  limits: LimitStore & { refund(day: string, stroops: bigint, id: string): Promise<void>; lastId(): string };
  chain: EventChain;
  key: Buffer;
  organizer: string;
  input: EventInput;
  totalStroops: bigint;
  code: string;
  now: number;
}): Promise<{ ok: true; code: string; account: string; fundedStroops: bigint } | CreateEventFail> {
  const { store, limits, input, code, organizer, now } = i;
  if (!(await store.openSlot(organizer, code))) return { ok: false, code: "too_many_open_events" };
  const funded = i.totalStroops + fundingBuffer(input.chests.length);
  const day = utcDay(now);
  const res = await reservePoolOutflow({ store: limits, stroops: funded, now });
  if (!res.ok) {
    await store.closeSlot(organizer, code).catch(() => undefined);
    return { ok: false, code: res.code === "pool_daily_cap" ? "pool_daily_cap" : "invalid_plan" };
  }
  const outflowId = limits.lastId();
  const undo = async () => {
    await store.closeSlot(organizer, code).catch(() => undefined);
    await limits.refund(day, funded, outflowId).catch(() => undefined);
  };

  const account = i.chain.newAccount();
  const record: EventRecord = {
    v: 1,
    code,
    title: input.title,
    organizer,
    account: account.publicKey,
    sealed: seal(i.key, code, JSON.stringify({ secret: account.secret, salts: input.chests.map((c) => c.salt) })),
    deadline: input.deadline,
    totalStroops: i.totalStroops.toString(),
    fundedStroops: funded.toString(),
    createdAt: new Date(now).toISOString(),
    chests: input.chests.map((c) => ({
      question: c.question,
      ...(c.hint ? { hint: c.hint } : {}),
      fingerprintHex: c.fingerprintHex,
      prizeStroops: c.prizeStroops.toString(),
      places: c.places,
    })),
  };
  // The record (and with it the only copy of the event key) is saved BEFORE any money moves.
  let saved = false;
  try {
    saved = await store.saveEvent(record);
  } catch {
    saved = false;
  }
  if (!saved) {
    await undo();
    return { ok: false, code: "storage" };
  }
  try {
    const { hash } = await i.chain.fund(account.publicKey, funded);
    await store.markFunded(code, hash);
  } catch (e) {
    console.error("event funding failed", (e as Error)?.name);
    await store.deleteEvent(code).catch(() => undefined);
    await undo();
    return { ok: false, code: "funding_failed" };
  }
  return { ok: true, code, account: account.publicKey, fundedStroops: funded };
}

/** What only the owner may read: the event key never leaves the server, the salts go into the QR links. */
export function openSecrets(key: Buffer, e: Pick<EventRecord, "code" | "sealed">): { secret: string; salts: string[] } {
  const v = JSON.parse(open(key, e.code, e.sealed)) as { secret: string; salts: string[] };
  if (typeof v.secret !== "string" || !Array.isArray(v.salts)) throw new Error("bad sealed event");
  return v;
}

/** A sent create_chest is valid for 60 s; after this an unseen one can no longer land. */
export const ATTEMPT_EXPIRES_MS = 90_000;

export type CreateChestResult =
  | ({ ok: true; already: boolean } & EventChestResult)
  | { ok: false; code: "bad_index" | "not_funded" | "pending" | "failed"; message?: string };

export async function createEventChest(i: {
  store: EventStore;
  chain: EventChain;
  key: Buffer;
  event: EventRecord;
  index: number;
  now: () => number;
  /** v2 ref of an on-chain id (lib/registry.ts) */
  refOf: (chestId: number) => number;
  /** publishes the public chest metadata (question, hint, kdf): the chest page needs it */
  publish: (index: number, r: EventChestResult) => Promise<void>;
  sleep?: (ms: number) => Promise<void>;
  polls?: number;
}): Promise<CreateChestResult> {
  const { store, chain, event, index } = i;
  const sleep = i.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  if (!Number.isSafeInteger(index) || index < 0 || index >= event.chests.length || event.chests.length > EVENT_LIMITS.maxChestsPerEvent)
    return { ok: false, code: "bad_index" };
  const done = await store.getChest(event.code, index);
  if (done) {
    await i.publish(index, done);
    return { ok: true, already: true, ...done };
  }
  if (!(await store.getFunded(event.code))) return { ok: false, code: "not_funded" };

  const finish = async (hash: string, chestId: number): Promise<CreateChestResult> => {
    const r = { ref: i.refOf(chestId), txHash: hash };
    await store.saveChest(event.code, index, r);
    const kept = (await store.getChest(event.code, index)) ?? r;
    await i.publish(index, kept);
    return { ok: true, already: false, ...kept };
  };
  const wait = async (hash: string): Promise<CreateStatus> => {
    for (let n = 0; n < (i.polls ?? 45); n++) {
      const st = await chain.createStatus(hash).catch((): CreateStatus => ({ status: "NOT_FOUND" }));
      if (st.status !== "NOT_FOUND") return st;
      await sleep(1000);
    }
    return { status: "NOT_FOUND" };
  };

  // A previous request may have sent a transaction and died before recording the result: never send a second one
  // while the first can still land (that would escrow the prize twice).
  const prev = await store.getAttempt(event.code, index);
  if (prev) {
    const st = await chain.createStatus(prev.hash).catch((): CreateStatus => ({ status: "NOT_FOUND" }));
    if (st.status === "SUCCESS") return finish(prev.hash, st.chestId);
    if (st.status === "NOT_FOUND" && i.now() - prev.at < ATTEMPT_EXPIRES_MS) return { ok: false, code: "pending" };
  }

  const plan = event.chests[index];
  let prepared: Awaited<ReturnType<EventChain["prepareCreate"]>>;
  try {
    prepared = await chain.prepareCreate({
      secret: openSecrets(i.key, event).secret,
      fingerprintHex: plan.fingerprintHex,
      prizeStroops: BigInt(plan.prizeStroops),
      places: plan.places,
      deadline: event.deadline,
    });
  } catch (e) {
    return { ok: false, code: "failed", message: String((e as Error)?.message ?? e).slice(0, 200) };
  }
  await store.setAttempt(event.code, index, { hash: prepared.hash, at: i.now() });
  try {
    await prepared.submit();
  } catch (e) {
    // the network refused it outright: it cannot land, so the next try may send a new one at once
    await store.setAttempt(event.code, index, { hash: prepared.hash, at: 0 });
    return { ok: false, code: "failed", message: String((e as Error)?.message ?? e).slice(0, 200) };
  }
  const st = await wait(prepared.hash);
  if (st.status === "SUCCESS") return finish(prepared.hash, st.chestId);
  if (st.status === "FAILED") return { ok: false, code: "failed", message: "the network rejected the chest" };
  return { ok: false, code: "pending" };
}
