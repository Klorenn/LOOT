import { NextRequest, NextResponse } from "next/server";
import { csrfGate, onchainSignerLookup, requireOrganizer } from "@/lib/organizer-auth";
import { createEvent } from "@/lib/event-create";
import { parseEventInput } from "@/lib/event-plan";
import { kvLimitStore, newEventCode } from "@/lib/event-store";
import { chainForRequest, eventBackend, ipGate, json, publicEventView } from "@/lib/event-server";
import { clientIp } from "@/lib/rate-limit";

export const maxDuration = 120;

const MESSAGES: Record<string, [number, string]> = {
  too_many_open_events: [409, "You already have 2 open events. Close one before creating another."],
  pool_daily_cap: [429, "The test-funds pool reached its daily limit. Try again tomorrow or use a smaller total."],
  funding_failed: [502, "The event account could not be funded. Nothing was created; try again."],
  storage: [503, "The event could not be saved. Try again."],
  invalid_plan: [400, "Bad event plan."],
};

/** The signed-in organizer's open events. */
export async function GET(req: NextRequest) {
  const a = await requireOrganizer(req);
  if (a instanceof NextResponse) return a;
  const b = eventBackend();
  if (b instanceof NextResponse) return b;
  const out = [];
  for (const code of await b.store.openCodes(a.organizer)) {
    const e = await b.store.getEvent(code);
    if (e && e.organizer === a.organizer) out.push(publicEventView(e, await b.store.getChests(code, e.chests.length)));
  }
  return json({ events: out });
}

/**
 * Step 1 of creating an event: checks the limits, creates the event's own account, funds it from the pool and saves
 * the plan. The chests are then created one by one with POST /api/event/<code>/chests. Answers never arrive here:
 * the browser sends fingerprints and salts.
 */
export async function POST(req: NextRequest) {
  const bad = csrfGate(req);
  if (bad) return bad;
  const a = await requireOrganizer(req, { recheckSigner: true, lookup: onchainSignerLookup }); // moves pool money: the passkey must still be a live signer
  if (a instanceof NextResponse) return a;
  const limited = await ipGate(clientIp(req));
  if (limited) return limited;
  const b = eventBackend();
  if (b instanceof NextResponse) return b;

  const parsed = parseEventInput(await req.json().catch(() => null), Math.floor(Date.now() / 1000));
  if (!parsed.ok) return json({ error: parsed.error, code: parsed.code }, 400);

  // An event past its deadline no longer takes claims, so it stops counting as open (its funds wait for close-all).
  const nowSec = Math.floor(Date.now() / 1000);
  for (const code of await b.store.openCodes(a.organizer)) {
    const e = await b.store.getEvent(code);
    if (e && e.organizer === a.organizer && e.deadline < nowSec) await b.store.closeSlot(a.organizer, code).catch(() => undefined);
  }

  let chain;
  try {
    chain = await chainForRequest();
  } catch {
    return json({ error: "event mode is not configured on this deployment", code: "not_configured" }, 503);
  }
  const r = await createEvent({
    store: b.store,
    limits: kvLimitStore(b.kv),
    chain,
    key: b.key,
    organizer: a.organizer,
    input: parsed.input,
    totalStroops: parsed.totalStroops,
    code: newEventCode(),
    now: Date.now(),
  });
  if (!r.ok) {
    const [status, error] = MESSAGES[r.code] ?? [500, "The event could not be created."];
    return json({ error, code: r.code }, status);
  }
  return json({ code: r.code, account: r.account, chests: parsed.input.chests.length });
}
