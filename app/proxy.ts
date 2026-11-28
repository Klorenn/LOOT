import { NextRequest, NextResponse } from "next/server";
import { NET_COOKIE, parseNet } from "@/lib/network";
import { NET_OVERRIDE_HEADER, apiNetOverride } from "@/lib/net-override";

/** `?net=mainnet|testnet` en un enlace compartido fija la red (cookie) y redirige al enlace limpio. */
export function proxy(req: NextRequest) {
  // Never trust a client-supplied override header; set it only for the public widget chest read.
  const headers = new Headers(req.headers);
  headers.delete(NET_OVERRIDE_HEADER);
  if (req.nextUrl.pathname.startsWith("/api/")) {
    const o = apiNetOverride(req.method, req.nextUrl.pathname, req.nextUrl.searchParams.get("net"));
    if (o) headers.set(NET_OVERRIDE_HEADER, o);
    return NextResponse.next({ request: { headers } });
  }
  const net = parseNet(req.nextUrl.searchParams.get("net"));
  if (!net) return NextResponse.next({ request: { headers } });
  const url = req.nextUrl.clone();
  url.searchParams.delete("net");
  const res = NextResponse.redirect(url);
  res.cookies.set(NET_COOKIE, net, { path: "/", maxAge: 31_536_000, sameSite: "lax" });
  return res;
}

export const config = { matcher: ["/((?!_next/|api/|.*\\..*).*)", "/api/chests/:ref"] };
