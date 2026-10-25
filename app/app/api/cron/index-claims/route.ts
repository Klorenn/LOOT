import { NextRequest, NextResponse } from "next/server";
import { INDEX_FILTERS, scanWithFilters } from "@/lib/chain";
import { commitRange, hasIndexStorage, readCursor } from "@/lib/claims-index";
import { encodeEvent, keepClaimed, type IndexedEvent } from "@/lib/claims-codec";
import { CONTRACTS } from "@/lib/config";
import { withRpc } from "@/lib/rpc";

/**
 * Indexador incremental de `claimed`/`created` (Vercel Cron, protegido con CRON_SECRET).
 * Escanea desde el cursor guardado hasta el ledger actual en tandas (STEP ledgers por tanda,
 * MAX_BATCHES por corrida; una tanda truncada se achica), guarda cada tanda en Blob y avanza el cursor. Si el cursor quedó fuera
 * de la ventana de retención del RPC, arranca en el ledger más viejo disponible (lo anterior se perdió).
 * Cada corrida es idempotente: repetir un rango reescribe lo mismo.
 */
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const STEP = 20_000; // ~28 h de ledgers por tanda
const MAX_BATCHES = 6;

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!hasIndexStorage()) {
    return NextResponse.json({ error: "Blob storage not configured" }, { status: 500 });
  }
  try {
    const health = await withRpc((s) => s.getHealth());
    const latest = health.latestLedger;
    const oldest = health.oldestLedger ?? 1;
    const cursor = await readCursor();
    let from = cursor ? Math.max(cursor.lastLedger + 1, oldest) : oldest;
    const firstLedger = cursor ? Math.min(cursor.firstLedger, from) : from;
    const gap = !!cursor && cursor.lastLedger + 1 < oldest;

    let batches = 0;
    let events = 0;
    let last = cursor?.lastLedger ?? from - 1;
    let step = STEP;
    while (from <= latest && batches < MAX_BATCHES) {
      const to = Math.min(from + step - 1, latest);
      const [claimed, created] = await Promise.all([
        scanWithFilters(INDEX_FILTERS.claimed(), { from, to }),
        scanWithFilters(INDEX_FILTERS.created(), { from, to }),
      ]);
      const rows: IndexedEvent[] = [
        ...claimed.events
          .filter((e) => keepClaimed(String(e.contractId ?? ""), e.topic[1], CONTRACTS.chest))
          .map((e) => encodeEvent("claimed", e)),
        ...created.events.map((e) => encodeEvent("created", e)),
      ];
      // una tanda truncada (demasiadas páginas) no se da por completa: se achica y se reintenta
      if (claimed.truncated || created.truncated) {
        if (step <= 500) throw new Error(`batch ${from}-${to} stays truncated at the minimum step`);
        step = Math.floor(step / 4);
        continue;
      }
      await commitRange(from, to, rows, firstLedger);
      events += rows.length;
      last = to;
      from = to + 1;
      batches++;
    }
    return NextResponse.json({
      ok: true,
      indexedTo: last,
      latest,
      caughtUp: last >= latest,
      batches,
      events,
      ...(gap ? { warning: "cursor was older than RPC retention; earlier events are lost" } : {}),
    });
  } catch (e) {
    console.error("index-claims", e);
    return NextResponse.json({ error: (e as { message?: string })?.message ?? "index failed" }, { status: 500 });
  }
}

