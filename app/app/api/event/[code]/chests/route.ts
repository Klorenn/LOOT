import { NextRequest, NextResponse } from "next/server";
import { csrfGate, onchainSignerLookup, requireOrganizer } from "@/lib/organizer-auth";
import { createEventChest } from "@/lib/event-create";
import { isEventOwner } from "@/lib/event-limits";
import { chainForRequest, eventBackend, ipGate, json, publishChestMeta } from "@/lib/event-server";
import { clientIp } from "@/lib/rate-limit";
import { refOf } from "@/lib/registry";
import { encodeChestId } from "@/lib/chest-code";

export const maxDuration = 120;

/**
 * Step 2 of creating an event, once per chest: `{ index }` creates that chest on-chain from the event account.
 * Idempotent: a chest that already exists is returned, and a transaction that may still land is never sent twice
 * (409 `pending`: ask again in a few seconds).
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const bad = csrfGate(req);
  if (bad) return bad;
  const a = await requireOrganizer(req, { recheckSigner: true, lookup: onchainSignerLookup }); // escrows the event's funds
  if (a instanceof NextResponse) return a;
  const limited = await ipGate(clientIp(req));
  if (limited) return limited;
  const b = eventBackend();
  if (b instanceof NextResponse) return b;
  const { code } = await ctx.params;
  const event = await b.store.getEvent(code);
  // same answer for "no such event" and "not yours": event codes are not an oracle
  if (!event || !isEventOwner(event, a.organizer)) return json({ error: "event not found", code: "not_found" }, 404);
  const body = (await req.json().catch(() => null)) as { index?: unknown } | null;
  const index = Number(body?.index);

  let chain;
  try {
    chain = await chainForRequest();
  } catch {
    return json({ error: "event mode is not configured on this deployment", code: "not_configured" }, 503);
  }
  const r = await createEventChest({
    store: b.store,
    chain,
    key: b.key,
    event,
    index,
    now: () => Date.now(),
    refOf: (id) => refOf(2, id),
    publish: (i, res) => publishChestMeta(event, i, res),
  });
  if (r.ok) return json({ index, chestCode: encodeChestId(r.ref), txHash: r.txHash, already: r.already });
  if (r.code === "pending") return json({ error: "This chest is still being created. Try again in a few seconds.", code: "pending" }, 409, { "retry-after": "5" });
  if (r.code === "bad_index") return json({ error: "bad chest index", code: "bad_request" }, 400);
  if (r.code === "not_funded") return json({ error: "The event account is not funded yet.", code: "not_funded" }, 409);
  console.error("event chest create failed", r.message);
  return json({ error: "The chest could not be created. Try again.", code: "failed" }, 502);
}
