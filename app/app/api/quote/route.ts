import { NextRequest, NextResponse } from "next/server";
import { quoteCreate } from "loot";
import { creatorSigner } from "@/lib/factory-server";

/** Fee breakdown shown before funding: prize + creation fee + fee reserve + simulated deploy cost. */
export async function GET(req: NextRequest) {
  try {
    const q = req.nextUrl.searchParams;
    const list = q.get("prizes");
    const quote = await quoteCreate({
      // podium: ?prizes=0.5,0.3,0.2 (claim order); equal: ?amount=2&slots=3
      ...(list
        ? { prizesXlm: list.split(",") }
        : { amountPerSlotXlm: q.get("amount") ?? "0", slots: Number(q.get("slots")) }),
      durationDays: Number(q.get("days")),
      creator: creatorSigner()?.publicKey,
    });
    return NextResponse.json(quote);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 400 },
    );
  }
}
