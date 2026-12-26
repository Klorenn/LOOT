import { StrKey } from "@stellar/stellar-sdk";
import { del, list, put } from "@vercel/blob";

/**
 * Relayer channel accounts (testnet only). The relayer used to sign every transaction from ONE source account, so
 * two claims in flight collided on its sequence number. A channel account is the source of exactly one in-flight
 * transaction and pays that transaction's fee from its own funding (Stellar docs: channel accounts). The bootstrap
 * kit creates and funds them (scripts/testnet/bootstrap, `--channels N`).
 *
 * Serverless instances share nothing, so the lease lives in the same private Blob store as the rate limits:
 * a write-once marker per channel and time slot. A channel is free when neither the current nor the previous
 * slot holds a marker, so a lease is exclusive for at least one whole slot even if it was taken in the last
 * millisecond of a slot, and a crashed holder frees itself after at most two slots. Errors skip the channel:
 * the failure mode is "busy", never two holders.
 */
export const CHANNEL_SLOT_MS = 180_000; // > the 120 s transaction timeout used by the claim route

/** Channel secrets for this network: `RELAYER_CHANNEL_SECRETS` (comma or whitespace separated). Mainnet has none. */
export function channelSecrets(c: { IS_MAINNET: boolean }, env: Record<string, string | undefined> = process.env): string[] {
  if (c.IS_MAINNET) return [];
  const out = new Set<string>();
  for (const s of (env.RELAYER_CHANNEL_SECRETS ?? "").split(/[\s,]+/)) if (StrKey.isValidEd25519SecretSeed(s)) out.add(s);
  return [...out];
}

export interface LeaseStore {
  /** Atomic first-writer-wins write at exactly `key`; false when it already exists. */
  addOnce(key: string): Promise<boolean>;
  /** True when at least one object lives under `prefix`. */
  any(prefix: string): Promise<boolean>;
  remove(key: string): Promise<void>;
}

export function memoryLeaseStore(): LeaseStore {
  const keys = new Set<string>();
  return {
    async addOnce(k) {
      if (keys.has(k)) return false;
      keys.add(k);
      return true;
    },
    async any(p) {
      for (const k of keys) if (k.startsWith(p)) return true;
      return false;
    },
    async remove(k) {
      keys.delete(k);
    },
  };
}

const token = () => process.env.LOOT_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN;
const auth = () => (token() ? { token: token()! } : {});

export const blobLeaseStore: LeaseStore = {
  async addOnce(key) {
    try {
      await put(key, JSON.stringify({ at: new Date().toISOString() }), {
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: false,
        contentType: "application/json",
        ...auth(),
      });
      return true;
    } catch (e) {
      if (/already exists/i.test((e as Error)?.message ?? "")) return false;
      throw e;
    }
  },
  async any(prefix) {
    return (await list({ prefix, limit: 1, ...auth() })).blobs.length > 0;
  },
  async remove(key) {
    await del(key, auth());
  },
};

export type ChannelLease = { index: number; publicKey: string; release: () => Promise<void> };

/**
 * Leases one free channel, trying each once from `start` (random by default, to spread callers). Null when every
 * channel is in flight or the list is empty: the caller answers "busy, retry" instead of sharing a source account.
 */
export async function acquireChannel(i: {
  store: LeaseStore;
  net: string;
  /** channel PUBLIC keys, in the order of the configured secrets */
  channels: string[];
  now?: number;
  start?: number;
}): Promise<ChannelLease | null> {
  const n = i.channels.length;
  if (n === 0) return null;
  const slot = Math.floor((i.now ?? Date.now()) / CHANNEL_SLOT_MS);
  const first = ((i.start ?? Math.floor(Math.random() * n)) % n + n) % n;
  for (let k = 0; k < n; k++) {
    const index = (first + k) % n;
    const base = `relay/${i.net}/channel/${i.channels[index]}/`;
    const key = `${base}${slot}/lease.json`;
    try {
      if (await i.store.any(`${base}${slot - 1}/`)) continue;
      if (!(await i.store.addOnce(key))) continue;
      return { index, publicKey: i.channels[index], release: () => i.store.remove(key).catch(() => undefined) };
    } catch (e) {
      console.error("channel lease store error", (e as Error)?.name);
    }
  }
  return null;
}

export type SignerLease = { ok: true; secret: string; channel: boolean; release: () => Promise<void> } | { ok: false };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Source account for one relayed transaction. With channels configured it leases one (a few quick rounds, then
 * `ok: false` = busy); without them it is the relayer's own account, exactly as before channels existed.
 */
export async function leaseSigner(i: {
  c: { IS_MAINNET: boolean; net: string };
  relayerSecret: string;
  /** public key of a secret seed (injected so this module does not sign anything itself) */
  publicKeyOf: (secret: string) => string;
  store?: LeaseStore;
  env?: Record<string, string | undefined>;
  rounds?: number;
  pauseMs?: number;
}): Promise<SignerLease> {
  const secrets = channelSecrets(i.c, i.env);
  if (secrets.length === 0) return { ok: true, secret: i.relayerSecret, channel: false, release: async () => undefined };
  const channels = secrets.map(i.publicKeyOf);
  const rounds = i.rounds ?? 3;
  for (let r = 0; r < rounds; r++) {
    const l = await acquireChannel({ store: i.store ?? blobLeaseStore, net: i.c.net, channels });
    if (l) return { ok: true, secret: secrets[l.index], channel: true, release: l.release };
    if (r < rounds - 1) await sleep(i.pauseMs ?? 400);
  }
  return { ok: false };
}
