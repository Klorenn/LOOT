import type { Metadata } from "next";
import { resolveWidgetRef, parseHostOrigin, parseNonce } from "@/lib/widget-popup";
import { parseNet } from "@/lib/network";
import { WidgetClaim } from "./widget-claim";

export const metadata: Metadata = {
  title: "Claim",
  robots: { index: false, follow: false },
};

/**
 * Popup opened by the embeddable widget (packages/widget). Query: hostOrigin (https origin of the embedding page,
 * http://localhost in dev) and nonce (random, echoed back). The proof, passkey and relayer all run here;
 * the host only receives the result over postMessage. With no opener it is a normal claim page.
 */
export default async function WidgetClaimPage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ ref }, q] = await Promise.all([params, searchParams]);
  const dev = process.env.NODE_ENV !== "production";
  return (
    <WidgetClaim
      chestRef={ref}
      chestId={resolveWidgetRef(ref)}
      hostOrigin={parseHostOrigin(q.hostOrigin, dev)}
      nonce={parseNonce(q.nonce)}
      dev={dev}
      requestedNet={parseNet(typeof q.network === "string" ? q.network : null)}
    />
  );
}
