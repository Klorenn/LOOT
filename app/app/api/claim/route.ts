import { NextRequest, NextResponse } from "next/server";
import { Keypair } from "@stellar/stellar-sdk";
import { basicNodeSigner } from "@stellar/stellar-sdk/contract";
import { Client, networks } from "chestzk-chest";
import { NETWORK } from "@/lib/config";
import { submitClaim } from "@chestzk/sdk";
import { relayerSigner } from "@/lib/factory-server";
import { isChestAddress } from "@/lib/factory-config";
import { clientIp, makeRateLimiter } from "@/lib/rate-limit";

// Claims cost the relayer real testnet fees: 1 per IP per 10s, 120 per hour overall.
const limited = makeRateLimiter({ perIpWindowMs: 10_000, globalWindowMs: 3_600_000, globalMax: 120 });

type Body = {
  /** factory chest (contract address); when set, chestId is ignored */
  chestAddress?: string;
  chestId: number;
  recipient: string;
  nullifierHex: string;
  proof: { a: string; b: string; c: string };
};

function hexToBuf(hex: string): Buffer {
  return Buffer.from(hex.replace(/^0x/, ""), "hex");
}

export async function POST(req: NextRequest) {
  const tooMany = limited(clientIp(req));
  if (tooMany) return NextResponse.json({ error: tooMany }, { status: 429 });
  try {
    const secret = process.env.RELAYER_SECRET;
    if (!secret) {
      return NextResponse.json(
        { error: "RELAYER_SECRET no configurado" },
        { status: 500 },
      );
    }

    const body = (await req.json()) as Body;

    // Factory chest: submit through @chestzk/sdk (relayer pays the fee, recipient signs nothing).
    if (body.chestAddress) {
      if (!isChestAddress(body.chestAddress)) {
        return NextResponse.json({ error: "bad chest address" }, { status: 400 });
      }
      const signer = relayerSigner();
      if (!signer) {
        return NextResponse.json({ error: "RELAYER_SECRET missing" }, { status: 500 });
      }
      const { txHash } = await submitClaim({
        chestAddress: body.chestAddress,
        recipient: body.recipient,
        nullifierHex: body.nullifierHex,
        proof: body.proof,
        signer,
      });
      return NextResponse.json({
        ok: true,
        hash: txHash,
        explorer: `https://stellar.expert/explorer/testnet/tx/${txHash}`,
      });
    }

    const kp = Keypair.fromSecret(secret);
    const { signTransaction } = basicNodeSigner(kp, NETWORK.passphrase);

    const client = new Client({
      ...networks.testnet,
      rpcUrl: NETWORK.rpcUrl,
      allowHttp: true,
      publicKey: kp.publicKey(),
      signTransaction,
    });

    const tx = await client.claim(
      {
        chest_id: BigInt(body.chestId),
        recipient: body.recipient,
        nullifier: hexToBuf(body.nullifierHex),
        proof: {
          a: hexToBuf(body.proof.a),
          b: hexToBuf(body.proof.b),
          c: hexToBuf(body.proof.c),
        },
      },
      {
        fee: "10000000",
        timeoutInSeconds: 120,
        // BN254 verify_proof necesita margen de instrucciones
        simulate: true,
      },
    );

    // Forzar leeway alto si el SDK lo expone en la simulación
    if (typeof (tx as { simulate?: (o?: object) => Promise<unknown> }).simulate === "function") {
      await (tx as { simulate: (o?: object) => Promise<unknown> }).simulate({
        instructionLeeway: 100_000_000,
      });
    }

    const sent = await tx.signAndSend();
    const hash =
      sent.sendTransactionResponse?.hash ||
      (sent as { hash?: string }).hash ||
      "";

    return NextResponse.json({
      ok: true,
      hash,
      explorer: hash
        ? `https://stellar.expert/explorer/testnet/tx/${hash}`
        : null,
      result: sent.result,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("claim error", e);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
