import { NextRequest, NextResponse } from "next/server";
import { eventNewIpGate } from "@/lib/event-limits";
import { eventModeGate } from "@/lib/event-mode";
import { CHALLENGE_TTL_MS, csrfGate, expectedRp, issueChallenge, readSecret } from "@/lib/organizer-auth";
import { blobMarkerStore } from "@/lib/persistent-limit";
import { clientIp } from "@/lib/rate-limit";

/** Step 1 of organizer sign-in: a server-issued, single-use, 2-minute WebAuthn challenge. Testnet only. */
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
  const now = Date.now();
  return NextResponse.json(
    { challenge: issueChallenge({ secret, now }), expiresAt: now + CHALLENGE_TTL_MS, rpId: expectedRp(new URL(req.url)).rpId },
    { headers: { "cache-control": "no-store" } },
  );
}
