import { NextResponse } from "next/server";
import { readIndex } from "@/lib/claims-index";

/** Eventos indexados (públicos, vienen de la cadena). Los navegadores no pueden leer el Blob privado. */
export const maxDuration = 30;

export async function GET() {
  try {
    const snap = await readIndex();
    if (!snap) return NextResponse.json({ indexed: false }, { headers: { "cache-control": "no-store" } });
    return NextResponse.json(
      { indexed: true, cursor: snap.cursor, events: snap.events },
      { headers: { "cache-control": "public, s-maxage=30, stale-while-revalidate=120" } },
    );
  } catch (e) {
    console.error("index/claims", e);
    return NextResponse.json({ indexed: false }, { status: 200, headers: { "cache-control": "no-store" } });
  }
}
