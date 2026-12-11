import { NextRequest, NextResponse } from "next/server";
import { eventNewIpGate } from "@/lib/event-limits";
import { eventModeGate } from "@/lib/event-mode";
import {
  SESSION_COOKIE,
  csrfGate,
  expectedRp,
  onchainSignerLookup,
  readSecret,
  requireOrganizer,
  sessionCookieOptions,
  signIn,
  type SignInBody,
} from "@/lib/organizer-auth";
import { blobMarkerStore } from "@/lib/persistent-limit";
import { clientIp } from "@/lib/rate-limit";

const NO_STORE = { "cache-control": "no-store" };

/** Who am I? 200 {organizer} with a valid session cookie, else 401. */
export async function GET(req: NextRequest) {
  const a = await requireOrganizer(req);
  if (a instanceof NextResponse) return a;
  return NextResponse.json({ organizer: a.organizer }, { headers: NO_STORE });
}

/** Step 2 of organizer sign-in: verify the passkey assertion over the issued challenge and set the session cookie. */
export async function POST(req: NextRequest) {
  const off = await eventModeGate();
  if (off) return off;
  const bad = csrfGate(req);
  if (bad) return bad;
  let secret: Buffer;
  try {
    secret = readSecret();
  } catch {
    return NextResponse.json({ error: "organizer sign-in is not configured", code: "not_configured" }, { status: 503 });
  }
  const gate = await eventNewIpGate({ store: blobMarkerStore, ip: clientIp(req) });
  if (!gate.ok) {
    return gate.reason === "unavailable"
      ? NextResponse.json({ error: "temporarily unavailable", code: "rate_limit_unavailable" }, { status: 503 })
      : NextResponse.json({ error: "too many requests", code: "rate_limited" }, { status: 429, headers: { "retry-after": "60" } });
  }
  let body: SignInBody;
  try {
    body = (await req.json()) as SignInBody;
  } catch {
    return NextResponse.json({ error: "bad request", code: "bad_request" }, { status: 400 });
  }
  const rp = expectedRp(new URL(req.url));
  const r = await signIn({
    secret,
    store: blobMarkerStore,
    lookup: onchainSignerLookup,
    expectedOrigins: rp.origins,
    expectedRpId: rp.rpId,
    now: Date.now(),
    body,
  });
  if (!r.ok) {
    if (r.reason === "bad_request") return NextResponse.json({ error: "bad request", code: "bad_request" }, { status: 400 });
    if (r.reason === "unavailable") return NextResponse.json({ error: "temporarily unavailable", code: "unavailable" }, { status: 503 });
    return NextResponse.json({ error: "sign-in failed", code: r.reason }, { status: 401, headers: NO_STORE });
  }
  const res = NextResponse.json({ organizer: r.organizer }, { headers: NO_STORE });
  res.cookies.set(SESSION_COOKIE, r.token, sessionCookieOptions());
  return res;
}

/** Sign out: expire the session cookie. */
export async function DELETE(req: NextRequest) {
  const off = await eventModeGate();
  if (off) return off;
  const bad = csrfGate(req);
  if (bad) return bad;
  const res = NextResponse.json({ ok: true }, { headers: NO_STORE });
  res.cookies.set(SESSION_COOKIE, "", { ...sessionCookieOptions(), maxAge: 0 });
  return res;
}
