import { get, list, put } from "@vercel/blob";
import { CURSOR_KEY, mergeEvents, rangeKey, type IndexCursor, type IndexedEvent } from "./claims-codec";

/**
 * Índice durable de eventos `claimed`/`created` en Vercel Blob (solo servidor).
 *   index/claims/cursor.json                    -> { lastLedger, firstLedger, updatedAt }
 *   index/claims/<from>-<to>.json               -> IndexedEvent[] de ese rango (solo rangos con eventos)
 * Lo escribe el cron /api/cron/index-claims; lo leen /api/index/claims y lib/chain.ts.
 */
const token = () => process.env.LOOT_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN;
export const hasIndexStorage = () =>
  Boolean(token() || (process.env.BLOB_STORE_ID && (process.env.VERCEL_OIDC_TOKEN || process.env.VERCEL)));
// Pasar el token explícito gana sobre OIDC (ver lib/chest-store.ts).
const auth = () => (token() ? { token: token()! } : {});

async function readJson<T>(key: string): Promise<T | null> {
  const r = await get(key, { access: "private", useCache: false, ...auth() }).catch(() => null);
  if (!r || r.statusCode !== 200) return null;
  return (await new Response(r.stream).json().catch(() => null)) as T | null;
}

async function writeJson(key: string, value: unknown) {
  await put(key, JSON.stringify(value), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true, // idempotente: reintentar un rango reescribe lo mismo
    contentType: "application/json",
    ...auth(),
  });
}

export const readCursor = () => readJson<IndexCursor>(CURSOR_KEY);

/** Guarda los eventos del rango (si hay) y avanza el cursor. El cursor va al final: nada se pierde si se corta. */
export async function commitRange(
  from: number,
  to: number,
  events: IndexedEvent[],
  firstLedger: number,
): Promise<IndexCursor> {
  if (events.length) await writeJson(rangeKey(from, to), events);
  const cursor: IndexCursor = { lastLedger: to, firstLedger, updatedAt: new Date().toISOString() };
  await writeJson(CURSOR_KEY, cursor);
  return cursor;
}

export type IndexSnapshot = { cursor: IndexCursor; events: IndexedEvent[] };

let memo: { at: number; snap: IndexSnapshot } | null = null;
const TTL_MS = 30_000;

/** Todo el índice (cursor + eventos). null si no hay storage o aún no corrió el cron. */
export async function readIndex(): Promise<IndexSnapshot | null> {
  if (memo && Date.now() - memo.at < TTL_MS) return memo.snap;
  if (!hasIndexStorage()) return null;
  const cursor = await readCursor();
  if (!cursor) return null;
  const keys: string[] = [];
  let next: string | undefined;
  do {
    const page = await list({ prefix: "index/claims/", limit: 1000, cursor: next, ...auth() });
    for (const b of page.blobs) if (b.pathname !== CURSOR_KEY) keys.push(b.pathname);
    next = page.hasMore ? page.cursor : undefined;
  } while (next);
  const lists = await Promise.all(keys.map((k) => readJson<IndexedEvent[]>(k)));
  const snap = { cursor, events: mergeEvents(lists.filter((l): l is IndexedEvent[] => !!l)) };
  memo = { at: Date.now(), snap };
  return snap;
}
