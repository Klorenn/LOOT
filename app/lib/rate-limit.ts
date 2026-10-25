import "server-only";

/**
 * Simple in-memory limiter (per server instance), same approach as /api/attack/normal:
 * enough for the demo, not a substitute for a shared limiter in production.
 */
export function makeRateLimiter(opts: {
  perIpWindowMs: number;
  globalWindowMs: number;
  globalMax: number;
}) {
  const lastByIp = new Map<string, number>();
  let globalHits: number[] = [];
  return function check(ip: string): string | null {
    const now = Date.now();
    globalHits = globalHits.filter((t) => now - t < opts.globalWindowMs);
    for (const [k, t] of lastByIp) {
      if (now - t >= opts.perIpWindowMs) lastByIp.delete(k);
    }
    const last = lastByIp.get(ip);
    if (last !== undefined) {
      const wait = Math.ceil((opts.perIpWindowMs - (now - last)) / 1000);
      return `Too fast: wait ${wait}s before submitting again.`;
    }
    if (globalHits.length >= opts.globalMax) {
      return "Relayer hourly limit reached (it pays real testnet fees). Try again later.";
    }
    lastByIp.set(ip, now);
    globalHits.push(now);
    return null;
  };
}

export function clientIp(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}
