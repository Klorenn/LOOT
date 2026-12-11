import { NextResponse } from "next/server";
import { cfg } from "./cfg";

/**
 * Event mode is testnet only, behind ONE flag: the request's network config. Every organizer/event route and
 * page asks `eventModeEnabled(config)`; there is no separate env toggle that could drift from the network.
 * Fails closed: anything that is not an internally consistent testnet config is "off".
 */
export function eventModeEnabled(config: { net: string; IS_MAINNET: boolean } | null | undefined): boolean {
  return !!config && config.net === "testnet" && config.IS_MAINNET === false;
}

/** Route guard: a bare 404 (the feature does not exist there) unless event mode is on for this request. */
export async function eventModeGate(): Promise<NextResponse | null> {
  if (eventModeEnabled(await cfg())) return null;
  return NextResponse.json({ error: "not found" }, { status: 404 });
}
