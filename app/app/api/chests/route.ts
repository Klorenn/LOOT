import { NextResponse } from "next/server";
import { Keypair } from "@stellar/stellar-sdk";
import { Client, networks } from "chestzk-chest";
import { DEMO_CHEST, NETWORK } from "@/lib/config";
import { listChests } from "@/lib/chest-store";
import { getChest, listChests as listFactoryChests } from "loot";

/** Chests from the ChestFactory (one contract each), read via loot. */
async function factoryChests() {
  try {
    const addrs = await listFactoryChests();
    const all = await Promise.all(
      addrs.map((a) => getChest(a).catch(() => null)),
    );
    return all.filter((c) => c !== null).map((c) => ({
      address: c.address,
      question: c.question,
      prizesXlm: c.prizesXlm,
      nextPlace: c.nextPlace
        ? { place: c.nextPlace.place, amountXlm: c.nextPlace.amountXlm }
        : null,
      slots: c.slots,
      claims: c.claims,
      slotsLeft: c.slotsLeft,
      balanceXlm: c.balanceXlm,
      expiry: c.expiry.toISOString(),
      closed: c.closed,
      expired: c.expired,
      creator: c.creator,
    }));
  } catch {
    return [];
  }
}

/** true = exists on-chain, false = ChestNotFound (#1), null = could not verify. */
async function existsOnChain(id: number): Promise<boolean | null> {
  const secret = process.env.RELAYER_SECRET;
  if (!secret) return null;
  try {
    const client = new Client({
      ...networks.testnet,
      rpcUrl: NETWORK.rpcUrl,
      allowHttp: true,
      publicKey: Keypair.fromSecret(secret).publicKey(),
    });
    const tx = await client.get_chest({ chest_id: BigInt(id) });
    return tx.result.isOk();
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (/Error\(Contract,\s*#1\)|ChestNotFound/i.test(message)) return false;
    return null;
  }
}

export async function GET() {
  const stored = await listChests();
  const demo = {
    id: DEMO_CHEST.id,
    template: "bounty",
    question: DEMO_CHEST.question,
    hint: DEMO_CHEST.hint,
    prize: DEMO_CHEST.prize,
    maxClaims: DEMO_CHEST.slots,
    createdAt: "2026-10-25T12:00:00Z",
  };
  const ids = new Set(stored.map((c) => c.id));
  const all = ids.has(demo.id) ? stored : [demo, ...stored];
  const chests = await Promise.all(
    all.map(async (c) => ({ ...c, onchain: await existsOnChain(c.id) })),
  );
  return NextResponse.json({ chests, factory: await factoryChests() });
}
