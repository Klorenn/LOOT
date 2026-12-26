import { randomBytes } from "node:crypto";
import { EVENT_LIMITS, type LimitStore } from "./event-limits";
import type { Kv } from "./event-kv";

/**
 * Event records (testnet only). One private object per event plus one write-once object per created chest:
 *   event/testnet/e/<code>/event.json      the plan, the event account and the SEALED secrets (lib/event-crypto.ts)
 *   event/testnet/e/<code>/funded.json     the funding transaction, once confirmed
 *   event/testnet/e/<code>/attempt/<i>.json  the last create_chest transaction sent for chest i (retry safety)
 *   event/testnet/e/<code>/chest/<i>.json  the on-chain chest of plan row i, write-once
 *   event/testnet/open/<organizer>/<code>.json   open-event slot of that passkey (limit: 2)
 *   event/testnet/outflow/<day>/<stroops>-<nonce>.json   pool money sent that UTC day (limit: 1,000 XLM)
 * Amounts are decimal strings of stroops (JSON has no bigint).
 */
const ROOT = "event/testnet/";
const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o/1/l/i: codes are read aloud and typed
export const EVENT_CODE = /^[a-hj-km-np-z2-9]{10}$/;

export function newEventCode(): string {
  const b = randomBytes(10);
  return Array.from(b, (x) => CODE_ALPHABET[x % CODE_ALPHABET.length]).join("");
}

export type EventChestPlan = { question: string; hint?: string; fingerprintHex: string; prizeStroops: string; places: number };
export type EventRecord = {
  v: 1;
  code: string;
  title: string;
  /** passkey smart-wallet address of the organizer */
  organizer: string;
  /** the event's own Stellar account (creator of every chest) */
  account: string;
  /** seal({ secret, salts[] }) with the event code as AAD */
  sealed: string;
  deadline: number;
  totalStroops: string;
  fundedStroops: string;
  createdAt: string;
  chests: EventChestPlan[];
};
export type EventChestResult = { ref: number; txHash: string };
export type EventAttempt = { hash: string; at: number };

const base = (code: string) => `${ROOT}e/${code}/`;

export function eventStore(kv: Kv) {
  return {
    saveEvent: (e: EventRecord) => kv.putOnce(`${base(e.code)}event.json`, e),
    getEvent: (code: string) => (EVENT_CODE.test(code) ? kv.get<EventRecord>(`${base(code)}event.json`) : Promise.resolve(null)),
    deleteEvent: (code: string) => kv.del(`${base(code)}event.json`),
    markFunded: (code: string, txHash: string) => kv.put(`${base(code)}funded.json`, { txHash }),
    getFunded: (code: string) => kv.get<{ txHash: string }>(`${base(code)}funded.json`),
    getAttempt: (code: string, i: number) => kv.get<EventAttempt>(`${base(code)}attempt/${i}.json`),
    setAttempt: (code: string, i: number, a: EventAttempt) => kv.put(`${base(code)}attempt/${i}.json`, a),
    saveChest: (code: string, i: number, r: EventChestResult) => kv.putOnce(`${base(code)}chest/${i}.json`, r),
    getChest: (code: string, i: number) => kv.get<EventChestResult>(`${base(code)}chest/${i}.json`),
    async getChests(code: string, n: number): Promise<(EventChestResult | null)[]> {
      return Promise.all(Array.from({ length: n }, (_, i) => kv.get<EventChestResult>(`${base(code)}chest/${i}.json`)));
    },
    /**
     * Takes one of the organizer's open-event slots: write the marker, count, and give it back when over the limit.
     * Two racing requests can both be refused, never both accepted beyond the limit.
     */
    async openSlot(organizer: string, code: string, max: number = EVENT_LIMITS.maxOpenEventsPerPasskey): Promise<boolean> {
      const key = `${ROOT}open/${organizer}/${code}.json`;
      await kv.put(key, { at: new Date().toISOString() });
      if ((await kv.keys(`${ROOT}open/${organizer}/`, max + 1)).length > max) {
        await kv.del(key).catch(() => undefined);
        return false;
      }
      return true;
    },
    closeSlot: (organizer: string, code: string) => kv.del(`${ROOT}open/${organizer}/${code}.json`),
    openCodes: async (organizer: string) =>
      (await kv.keys(`${ROOT}open/${organizer}/`)).map((k) => k.slice(k.lastIndexOf("/") + 1).replace(/\.json$/, "")),
  };
}
export type EventStore = ReturnType<typeof eventStore>;

/** The limits' persistence (lib/event-limits.ts) over the same store. The amount lives in the key, so a list is enough. */
export function kvLimitStore(kv: Kv, nonce: () => string = () => randomBytes(6).toString("hex")): LimitStore & {
  /** gives back an outflow reservation made by the last successful `tryAddOutflow` with this nonce source */
  refund(day: string, stroops: bigint, id: string): Promise<void>;
  lastId(): string;
} {
  let last = "";
  const sum = async (day: string) => {
    let t = BigInt(0);
    for (const k of await kv.keys(`${ROOT}outflow/${day}/`, 5000)) {
      const m = /\/(\d+)-[0-9a-f]+\.json$/.exec(k);
      if (m) t += BigInt(m[1]);
    }
    return t;
  };
  return {
    async countOpenEvents(organizer) {
      return (await kv.keys(`${ROOT}open/${organizer}/`, EVENT_LIMITS.maxOpenEventsPerPasskey + 1)).length;
    },
    outflowOn: sum,
    async tryAddOutflow(day, stroops, cap) {
      const id = nonce();
      const key = `${ROOT}outflow/${day}/${stroops}-${id}.json`;
      await kv.put(key, 1);
      if ((await sum(day)) > cap) {
        await kv.del(key).catch(() => undefined);
        return false;
      }
      last = id;
      return true;
    },
    refund: (day, stroops, id) => kv.del(`${ROOT}outflow/${day}/${stroops}-${id}.json`),
    lastId: () => last,
  };
}
