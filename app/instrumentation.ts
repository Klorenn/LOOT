import { NET_COOKIE, parseNet, type Net } from "@/lib/network";
import { NET_OVERRIDE_HEADER } from "@/lib/net-override";

/** Registra cómo el servidor lee la red de la petición (cookie `loot_net`); ver lib/cfg.ts. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { cookies, headers } = await import("next/headers");
  (globalThis as { __lootServerNet?: () => Promise<Net | null> }).__lootServerNet = async () => {
    try {
      // proxy.ts sets this header only for the public widget chest read (never from the client).
      const o = parseNet((await headers()).get(NET_OVERRIDE_HEADER));
      if (o) return o;
      return parseNet((await cookies()).get(NET_COOKIE)?.value);
    } catch {
      return null; // fuera de una petición (build/prerender): testnet por defecto
    }
  };
}
