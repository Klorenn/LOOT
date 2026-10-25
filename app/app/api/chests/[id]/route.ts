import { NextRequest, NextResponse } from "next/server";
import { DEMO_CHEST, DEMO_CHEST_FALLBACK } from "@/lib/config";
import { getChestMeta } from "@/lib/chest-store";
import { getChest, saltFromQuestion } from "loot";
import { isChestAddress } from "@/lib/factory-config";

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;

  // Factory chest (contract address): everything is read on-chain through the SDK.
  if (isChestAddress(id)) {
    try {
      const c = await getChest(id);
      return NextResponse.json({
        id,
        address: c.address,
        template: "bounty",
        question: c.question,
        salt: saltFromQuestion(c.question).toString(),
        fingerprintHex: c.fingerprintHex,
        prize: Number(c.prizesXlm[0]),
        prizeLabel: c.prizesXlm.every((x) => x === c.prizesXlm[0])
          ? `${c.prizesXlm[0]} XLM`
          : `${c.prizesXlm.join(" / ")} XLM`,
        prizes: c.prizesXlm,
        nextPlace: c.nextPlace
          ? { place: c.nextPlace.place, amountXlm: c.nextPlace.amountXlm }
          : null,
        maxClaims: c.slots,
        claims: c.claims,
        slotsLeft: c.slotsLeft,
        balanceXlm: c.balanceXlm,
        expiry: c.expiry.toISOString(),
        closed: c.closed,
        expired: c.expired,
        creator: c.creator,
      });
    } catch {
      return NextResponse.json({ error: "not found" }, { status: 404 });
    }
  }

  const n = Number(id);

  if (n === DEMO_CHEST.id || n === DEMO_CHEST_FALLBACK.id) {
    const fallback = n === DEMO_CHEST_FALLBACK.id;
    return NextResponse.json({
      id: n,
      question: DEMO_CHEST.question,
      hint: DEMO_CHEST.hint,
      salt: DEMO_CHEST.salt,
      fingerprintHex: DEMO_CHEST.fingerprintHex,
      prize: fallback ? 100 : DEMO_CHEST.prize,
      prizeLabel: fallback ? DEMO_CHEST_FALLBACK.prizeLabel : DEMO_CHEST.prizeLabel,
      maxClaims: DEMO_CHEST.slots,
      template: "bounty",
    });
  }

  // Cofre #1 legacy: misma pregunta en UI, pero la huella era de "42".
  if (n === 1) {
    return NextResponse.json({
      id: 1,
      question: "Legacy chest (demo v0) — use /chest/2",
      hint: "Respuesta histórica: 42",
      salt: "7",
      fingerprintHex:
        "06c2f5aaf2800f039ea9ab82643ef44b84609fdb5bdad06653d147c7aff34bd5",
      prize: 100,
      prizeLabel: "100 CHEST",
      maxClaims: 5,
      template: "bounty",
    });
  }

  const meta = await getChestMeta(n);
  if (!meta) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  return NextResponse.json({
    ...meta,
    prizeLabel: `${meta.prize} USDC`,
  });
}
