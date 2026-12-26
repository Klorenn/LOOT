import { promises as fs } from "node:fs";
import path from "node:path";
import { del, get, list, put } from "@vercel/blob";

/**
 * Small key-value store for event mode (testnet only), over the same PRIVATE Blob store as chest metadata.
 * Without Blob credentials and outside Vercel it falls back to files under data/event-kv (local development);
 * on Vercel without credentials every call throws, so callers fail closed.
 */
export interface Kv {
  get<T>(key: string): Promise<T | null>;
  /** First writer wins: false when the key already exists. */
  putOnce(key: string, value: unknown): Promise<boolean>;
  put(key: string, value: unknown): Promise<void>;
  /** Full keys under `prefix` (up to `limit`, default 1000). */
  keys(prefix: string, limit?: number): Promise<string[]>;
  del(key: string): Promise<void>;
}

export function memoryKv(): Kv & { dump(): Map<string, string> } {
  const m = new Map<string, string>();
  return {
    async get<T>(k: string) {
      return m.has(k) ? (JSON.parse(m.get(k)!) as T) : null;
    },
    async putOnce(k, v) {
      if (m.has(k)) return false;
      m.set(k, JSON.stringify(v));
      return true;
    },
    async put(k, v) {
      m.set(k, JSON.stringify(v));
    },
    async keys(p, limit = 1000) {
      return [...m.keys()].filter((k) => k.startsWith(p)).sort().slice(0, limit);
    },
    async del(k) {
      m.delete(k);
    },
    dump: () => m,
  };
}

const token = () => process.env.LOOT_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN;
const auth = () => (token() ? { token: token()! } : {});
const hasBlob = () => Boolean(token() || (process.env.BLOB_STORE_ID && (process.env.VERCEL_OIDC_TOKEN || process.env.VERCEL)));
const JSON_OPTS = { access: "private", addRandomSuffix: false, contentType: "application/json" } as const;

const blobKv: Kv = {
  async get<T>(key: string) {
    const r = await get(key, { access: "private", useCache: false, ...auth() }).catch(() => null);
    if (!r || r.statusCode !== 200) return null;
    return (await new Response(r.stream).json().catch(() => null)) as T | null;
  },
  async putOnce(key, value) {
    try {
      await put(key, JSON.stringify(value), { ...JSON_OPTS, allowOverwrite: false, ...auth() });
      return true;
    } catch (e) {
      if (/already exists|BlobAlreadyExists/i.test(`${(e as Error)?.name} ${(e as Error)?.message}`)) return false;
      throw e;
    }
  },
  async put(key, value) {
    await put(key, JSON.stringify(value), { ...JSON_OPTS, allowOverwrite: true, ...auth() });
  },
  async keys(prefix, limit = 1000) {
    const out: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await list({ prefix, limit: Math.min(1000, limit - out.length), cursor, ...auth() });
      out.push(...page.blobs.map((b) => b.pathname));
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor && out.length < limit);
    return out;
  },
  async del(key) {
    await del(key, auth());
  },
};

const DIR = () => path.join(process.cwd(), "data", "event-kv");
const fileOf = (key: string) => path.join(DIR(), encodeURIComponent(key));
const fileKv: Kv = {
  async get<T>(key: string) {
    try {
      return JSON.parse(await fs.readFile(fileOf(key), "utf8")) as T;
    } catch {
      return null;
    }
  },
  async putOnce(key, value) {
    await fs.mkdir(DIR(), { recursive: true });
    try {
      await fs.writeFile(fileOf(key), JSON.stringify(value), { flag: "wx", mode: 0o600 });
      return true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "EEXIST") return false;
      throw e;
    }
  },
  async put(key, value) {
    await fs.mkdir(DIR(), { recursive: true });
    await fs.writeFile(fileOf(key), JSON.stringify(value), { mode: 0o600 });
  },
  async keys(prefix, limit = 1000) {
    const names = await fs.readdir(DIR()).catch(() => [] as string[]);
    return names.map(decodeURIComponent).filter((k) => k.startsWith(prefix)).sort().slice(0, limit);
  },
  async del(key) {
    await fs.rm(fileOf(key), { force: true });
  },
};

/** The store for this deployment. Throws on Vercel without Blob credentials (fail closed). */
export function eventKv(): Kv {
  if (hasBlob()) return blobKv;
  if (process.env.VERCEL) throw new Error("event storage is not configured");
  return fileKv;
}
