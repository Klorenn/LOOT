import { NextRequest, NextResponse } from "next/server";
import { eventModeGate } from "@/lib/event-mode";
import { eventBackend, json, publicEventView } from "@/lib/event-server";

/** Public view of an event: title, deadline and its chests (question, prize, places, chest link code). */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const off = await eventModeGate();
  if (off) return off;
  const b = eventBackend();
  if (b instanceof NextResponse) return b;
  const { code } = await ctx.params;
  const e = await b.store.getEvent(code);
  if (!e) return json({ error: "event not found", code: "not_found" }, 404);
  return json(publicEventView(e, await b.store.getChests(e.code, e.chests.length)));
}
