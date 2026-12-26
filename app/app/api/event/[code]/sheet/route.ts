import { NextRequest, NextResponse } from "next/server";
import { onchainSignerLookup, requireOrganizer } from "@/lib/organizer-auth";
import { openSecrets } from "@/lib/event-create";
import { isEventOwner } from "@/lib/event-limits";
import { eventBackend, json, publicEventView } from "@/lib/event-server";

/**
 * The QR sheet's data, for the event's organizer only: the public view plus each chest's salt, which goes into the
 * printed link (`/chest/<code>#s=<salt>`). The event key is never returned.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const a = await requireOrganizer(req, { recheckSigner: true, lookup: onchainSignerLookup }); // exports the links that unlock the chests
  if (a instanceof NextResponse) return a;
  const b = eventBackend();
  if (b instanceof NextResponse) return b;
  const { code } = await ctx.params;
  const event = await b.store.getEvent(code);
  if (!event || !isEventOwner(event, a.organizer)) return json({ error: "event not found", code: "not_found" }, 404);
  let salts: string[];
  try {
    salts = openSecrets(b.key, event).salts;
  } catch {
    return json({ error: "event secrets unreadable", code: "not_configured" }, 503);
  }
  const view = publicEventView(event, await b.store.getChests(event.code, event.chests.length));
  return json({ ...view, chests: view.chests.map((c, i) => ({ ...c, salt: salts[i] })) });
}
