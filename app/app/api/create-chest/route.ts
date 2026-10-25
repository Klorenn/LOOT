import { NextRequest, NextResponse } from "next/server";
import { createChestFromFingerprint } from "loot";
import { requireAdmin } from "@/lib/admin-auth";
import { creatorSigner } from "@/lib/factory-server";

type Body = {
  question: string;
  fingerprintHex: string;
  /** prize per place in claim order (podium), or amountPerSlotXlm + slots (equal) */
  prizesXlm?: (number | string)[];
  amountPerSlotXlm?: number | string;
  slots?: number;
  durationDays: number;
  meta?: { template?: string; hint?: string };
};

/**
 * Creates a chest through the ChestFactory (one contract per chest) using loot,
 * signing as the server CREATOR account. The answer never reaches the server: the client
 * sends only the fingerprint (salt is derived from the on-chain question).
 */
export async function POST(req: NextRequest) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  try {
    const signer = creatorSigner();
    if (!signer) {
      return NextResponse.json({ error: "CREATOR_SECRET missing" }, { status: 500 });
    }
    const body = (await req.json()) as Body;
    const r = await createChestFromFingerprint({
      question: body.question,
      fingerprintHex: body.fingerprintHex,
      ...(body.prizesXlm
        ? { prizesXlm: body.prizesXlm }
        : { amountPerSlotXlm: body.amountPerSlotXlm, slots: body.slots }),
      durationDays: body.durationDays,
      signer,
    });
    const origin = req.headers.get("origin") || "http://localhost:3000";
    return NextResponse.json({
      ok: true,
      chestAddress: r.chestAddress,
      chestId: r.chestAddress,
      hash: r.txHash,
      link: `${origin}/chest/${r.chestAddress}`,
      explorer: `https://stellar.expert/explorer/testnet/tx/${r.txHash}`,
      meta: body.meta,
      widget: `<script src="${origin}/widget.js" data-chest="${r.chestAddress}"></script>`,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("create-chest", e);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
