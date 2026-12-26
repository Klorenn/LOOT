import { NextRequest, NextResponse, after } from "next/server";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { basicNodeSigner } from "@stellar/stellar-sdk/contract";
import {
  Client,
  ClientV2,
  ClaimSimulationError,
  buildClaimTxWithAuth,
  checkClaimAuthEntry,
  prepareClaimAuth,
  sendAndWait,
  type ClaimArgs,
} from "@findloot/chest";
import { registryFor } from "@/lib/registry";
import { cfg } from "@/lib/cfg";
import { relayMaxFee, relayerSecretFor } from "@/lib/relay-guard";
import { readChest } from "@/lib/chain";
import { isChestAllowed } from "@/lib/chest-allow";
import { resourceFeeOf } from "@/lib/sim-fee";
import { decideSponsor, relayerBalance, reserveFee } from "@/lib/relay-limits";
import { withRpcUrl } from "@/lib/rpc";
import { relayLimit } from "@/lib/rate-limit";
import { relayGate } from "@/lib/relay-gate";
import { leaseSigner, type SignerLease } from "@/lib/relay-channels";
import { blobMarkerStore, chestClaimQuota, gateDenial } from "@/lib/persistent-limit";
import { sponsorPrizeError } from "@/lib/claim-sponsor";
import { openV2, testnetFeatures } from "@/lib/testnet-features";
import { inclusionFee } from "@/lib/inclusion-fee";
import { checkRelayerBalance } from "@/lib/relayer-alert";
import { RECIPIENT_NOT_SUPPORTED, contractWasmHash, sponsorableRecipient } from "@/lib/claim-recipient";
import { isV2Ref } from "@/lib/registry";
import { Server } from "@stellar/stellar-sdk/rpc";
import { getChestMeta, reserveSetClaim, type SetClaimReservation } from "@/lib/chest-store";
import { SET_ALREADY_CLAIMED_CODE, SET_ALREADY_CLAIMED_MSG } from "@/lib/chest-set";

type Body = {
  chestId: number;
  recipient: string;
  nullifierHex: string;
  proof: { a: string; b: string; c: string };
  /**
   * Registry v2 only (the contract requires the recipient's signature). Two calls:
   * 1. `phase: "prepare"` -> the relayer simulates and returns the UNSIGNED auth entry to sign;
   * 2. same body + `signedAuthEntry` (base64 XDR) -> the relayer checks it, pays the fee and submits.
   */
  phase?: "prepare";
  signedAuthEntry?: string;
};

function hexToBuf(hex: string): Buffer {
  return Buffer.from(hex.replace(/^0x/, ""), "hex");
}

const isHex = (v: unknown, bytes: number): v is string =>
  typeof v === "string" &&
  new RegExp(`^(0x)?[0-9a-fA-F]{${bytes * 2}}$`).test(v);

function validBody(b: Partial<Body> | null): b is Body {
  return (
    !!b &&
    Number.isSafeInteger(b.chestId) &&
    (b.chestId as number) >= 0 &&
    typeof b.recipient === "string" &&
    /^[GC][A-Z2-7]{55}$/.test(b.recipient) &&
    isHex(b.nullifierHex, 32) &&
    !!b.proof &&
    isHex(b.proof.a, 64) &&
    isHex(b.proof.b, 128) &&
    isHex(b.proof.c, 64) &&
    (b.phase === undefined || b.phase === "prepare") &&
    (b.signedAuthEntry === undefined ||
      (typeof b.signedAuthEntry === "string" &&
        b.signedAuthEntry.length <= 8192 &&
        /^[A-Za-z0-9+/]+={0,2}$/.test(b.signedAuthEntry)))
  );
}

const claimArgsOf = (b: Body, id: number): ClaimArgs => ({
  chestId: BigInt(id),
  recipient: b.recipient,
  nullifier: hexToBuf(b.nullifierHex),
  proof: { a: hexToBuf(b.proof.a), b: hexToBuf(b.proof.b), c: hexToBuf(b.proof.c) },
});

/** Contract code ("Error(Contract, #N)") from a simulation / submit error, or null. */
const contractCodeOf = (e: unknown) =>
  (e instanceof Error ? e.message : String(e)).match(/Error\(Contract,\s*#(\d+)\)/)?.[1] ?? null;

export async function POST(req: NextRequest) {
  const c = await cfg();
  const { NETWORK, CONTRACTS, net } = c;
  if (relayLimit(req, "claim", net)) {
    return NextResponse.json({ error: "too many requests" }, { status: 429, headers: { "retry-after": "60" } });
  }
  let setClaim: SetClaimReservation | null = null;
  let submitted = false;
  let claimQuota = null as { release: () => Promise<void> } | null; // mainnet v2: sponsored-claim quota slot (see takeQuota)
  let lease = null as Extract<SignerLease, { ok: true }> | null; // testnet v2: the channel account that is this tx's source
  try {
    // secreto de LA red de la petición: nunca se cae al de la otra
    const secret = relayerSecretFor(c);
    if (!secret) {
      console.error(`claim: relayer secret for ${net} missing`);
      return NextResponse.json(
        { error: "server not configured" },
        { status: 500 },
      );
    }

    if (c.IS_MAINNET) {
      const d = decideSponsor({
        mainnet: true,
        balance: await relayerBalance(c, Keypair.fromSecret(secret).publicKey()),
        registrations: 0,
        deploy: false,
      });
      if (!d.ok) return NextResponse.json({ error: d.message, code: d.reason }, { status: 503 });
    }

    const parsed = (await req.json().catch(() => null)) as Partial<Body> | null;
    if (!validBody(parsed)) {
      return NextResponse.json({ error: "bad request" }, { status: 400 });
    }
    const body = parsed;
    const preparing = body.phase === "prepare";
    // The two-step, wallet-signed flow exists only for registry v2 chests (testnet, and mainnet when openV2 is on).
    // Refused here, before any store write or RPC, so a v1 chest or a mainnet without open v2 never takes another path.
    if ((preparing || body.signedAuthEntry !== undefined) && (!isV2Ref(body.chestId) || (c.IS_MAINNET && !openV2(c)))) {
      return NextResponse.json({ error: "this chest does not take a wallet signature" }, { status: 400 });
    }
    // Persistent global limit, after cheap validation so junk requests don't cost a store write (testnet, and mainnet when
    // openV2 is on; otherwise a pass-through). Both v2 steps go through it: prepare runs a simulation on the relayer's behalf.
    const gate = await relayGate(req, c, "claim");
    if (!gate.ok) return gate.res;
    const kp = Keypair.fromSecret(secret);
    const { signTransaction } = basicNodeSigner(kp, NETWORK.passphrase);

    // Solo cofres que pagan XLM nativo y, en mainnet, cofres habilitados (id) o de un creador aprobado (on-chain):
    // cualquiera puede crear el cofre #1 en el registro público, así que el id solo no alcanza.
    const chestId = Number(body.chestId);
    let chest: Awaited<ReturnType<typeof readChest>>;
    try {
      chest = await readChest(chestId);
    } catch {
      return NextResponse.json({ error: "chest not found" }, { status: 404 });
    }
    if (chest.token !== c.XLM_SAC) {
      return NextResponse.json({ error: "this chest does not pay native XLM" }, { status: 403 });
    }
    // mainnet registry v2 is open: any v2 chest can be claimed (claims are never exposure-limited)
    if (!isChestAllowed({ restricted: c.IS_MAINNET && !(isV2Ref(chestId) && openV2(c)), ids: c.ALLOWED_CHEST_IDS, creators: c.CREATOR_ALLOWLIST }, chestId, chest.creator)) {
      return NextResponse.json({ error: "this chest is not enabled" }, { status: 403 });
    }

    // registry that holds this chest (v1 by plain id, v2 by ref) and the on-chain id inside it
    const reg = registryFor({ chest: CONTRACTS.chest, chestV2: c.REGISTRY_V2.chest }, chestId);
    if (reg.version !== 2 && (preparing || body.signedAuthEntry)) {
      return NextResponse.json({ error: "this chest does not take a wallet signature" }, { status: 400 });
    }
    // Mainnet: v2 chests are created permissionlessly, so only those paying a real prize per claim are sponsored
    // (prize from get_chest above). A per-chest daily quota of verified claims follows the signature check.
    if (c.IS_MAINNET && reg.version === 2) {
      const tooSmall = sponsorPrizeError(chest.prize);
      if (tooSmall) {
        await gate.release();
        return NextResponse.json(tooSmall, { status: 403 });
      }
    }
    // Registry v2: require_auth runs the recipient's own auth code inside the tx the relayer pays for. Only G
    // accounts and the canonical passkey wallet wasm are sponsored (lib/claim-recipient.ts).
    if (reg.version === 2 && !StrKey.isValidEd25519PublicKey(body.recipient)) {
      const wasm = StrKey.isValidContract(body.recipient)
        ? await withRpcUrl((u) => contractWasmHash(new Server(u, { allowHttp: true }), body.recipient)).catch(() => null)
        : null;
      if (!sponsorableRecipient(body.recipient, wasm)) return NextResponse.json(RECIPIENT_NOT_SUPPORTED, { status: 403 });
    }
    // Registry v2: the recipient signs the claim (require_auth). Step 1 returns the entry to sign.
    if (reg.version === 2 && preparing) {
      try {
        const prep = await withRpcUrl((rpcUrl) =>
          prepareClaimAuth(new Server(rpcUrl, { allowHttp: true }), {
            networkPassphrase: NETWORK.passphrase,
            contractId: reg.contractId,
            source: kp.publicKey(),
            args: claimArgsOf(body, reg.id),
          }),
        );
        return NextResponse.json({ ok: true, phase: "prepare", ...prep });
      } catch (e) {
        const code = contractCodeOf(e);
        if (!(e instanceof ClaimSimulationError)) console.error("claim prepare error", e);
        return NextResponse.json({ error: code ? `Error(Contract, #${code})` : "claim failed" }, { status: 500 });
      }
    }
    let signedAuth: ReturnType<typeof checkClaimAuthEntry> | null = null;
    if (reg.version === 2) {
      if (!body.signedAuthEntry) {
        return NextResponse.json({ error: "wallet signature required", code: "auth_required" }, { status: 400 });
      }
      try {
        signedAuth = checkClaimAuthEntry(body.signedAuthEntry, {
          contractId: reg.contractId,
          args: claimArgsOf(body, reg.id),
        });
      } catch (e) {
        return NextResponse.json(
          { error: `bad wallet signature: ${e instanceof Error ? e.message : "invalid"}`, code: "bad_auth" },
          { status: 400 },
        );
      }
    }

    // Mainnet v2: cap on sponsored claims per chest per day. checkClaimAuthEntry is structural only, so the quota is NOT
    // taken here: it is taken inside attemptV2 once the claim SIMULATES successfully (proof + require_auth verified),
    // right before submit, and released if the submit definitely fails. Junk requests cannot burn a chest's quota.
    class QuotaDenied extends Error {
      constructor(readonly reason: "chest_quota" | "unavailable" | "set_creator" | "meta_ip") {
        super("claim quota");
      }
    }
    const takeQuota = async () => {
      if (!(c.IS_MAINNET && reg.version === 2) || claimQuota) return;
      const q = await chestClaimQuota({ store: blobMarkerStore, net: c.net, ref: chestId });
      if (!q.ok) throw new QuotaDenied(q.reason);
      claimQuota = q;
    };

    // Chest sets: ONE Loot per account per set, enforced here only (OFF-CHAIN). This binds callers of this
    // relayer; it does NOT stop someone who uses a second account (sybil) or calls the contract directly.
    // On-chain enforcement is a separate contract change. Reserved atomically BEFORE anything is sent.
    // The metadata read fails open: if the store is unreachable the chest is treated as a normal chest.
    const setRef = testnetFeatures(c) ? (await getChestMeta(chestId).catch(() => null))?.set : undefined;
    if (setRef) {
      setClaim = await reserveSetClaim(setRef.id, body.recipient, chestId);
      if (!setClaim.ok)
        return NextResponse.json({ error: SET_ALREADY_CLAIMED_MSG, code: SET_ALREADY_CLAIMED_CODE }, { status: 409 });
    }

    // Testnet v2: one channel account per in-flight claim, so concurrent claims never share a sequence number
    // (lib/relay-channels.ts). Without channels configured the relayer account signs, as before.
    let payer = kp;
    if (reg.version === 2) {
      const l = await leaseSigner({ c, relayerSecret: secret, publicKeyOf: (s) => Keypair.fromSecret(s).publicKey() });
      if (!l.ok) {
        if (setClaim?.ok) await setClaim.release(); // nothing was sent
        await gate.release();
        return NextResponse.json(
          { error: "The relayer is busy. Try again in a few seconds.", code: "relayer_busy" },
          { status: 503, headers: { "retry-after": "2" } },
        );
      }
      lease = l;
      payer = Keypair.fromSecret(l.secret);
    }

    // v2 claims have their own, tighter cap (close to the measured cost: see lib/relay-fee-cap.ts)
    const maxFee = relayMaxFee(c, reg.version === 2 ? "claim_v2" : "claim");
    class FeeCapError extends Error {}

    // Escritura: RPC primario; fallback solo ante error de red (ver lib/rpc.ts).
    // Fee de inclusión dinámica (ver lib/inclusion-fee.ts); se sube más ante TRY_AGAIN (y la fee total sigue acotada por maxFee).
    type Sent = { hash: string; ledger: number | null; result?: unknown };
    const attemptV2 = (inclusion: string): Promise<Sent> =>
      withRpcUrl(
        async (rpcUrl) => {
          const server = new Server(rpcUrl, { allowHttp: true });
          const { tx, resourceFee } = await buildClaimTxWithAuth(server, {
            networkPassphrase: NETWORK.passphrase,
            contractId: reg.contractId,
            source: payer.publicKey(),
            args: claimArgsOf(body, reg.id),
            auth: signedAuth!,
            fee: inclusion,
            timeoutInSeconds: 120,
            // same margin as the v1 path: BN254 verify_proof needs instruction headroom
            instructionLeeway: 100_000_000,
          });
          // Cap on the FINAL tx (simulated resource + inclusion) before signing.
          if (resourceFee + BigInt(inclusion) > maxFee) {
            throw new FeeCapError(`claim fee ${resourceFee + BigInt(inclusion)} above the cap ${maxFee}`);
          }
          await takeQuota(); // the claim simulated fine: now it costs the chest one sponsored claim
          tx.sign(payer); // the relayer (or its channel) signs only the envelope (fee payer); the player signed the auth entry
          submitted = true; // from here on the outcome can be unknown (timeout, lost response)
          const r = await sendAndWait(server, tx);
          return { hash: r.hash, ledger: r.ledger };
        },
        { write: true },
      );

    const attemptV1 = (inclusion: string): Promise<Sent> =>
      withRpcUrl(
        async (rpcUrl) => {
          const Registry = reg.version === 2 ? ClientV2 : Client;
          const client = new Registry({
            networkPassphrase: NETWORK.passphrase,
            contractId: reg.contractId,
            rpcUrl,
            allowHttp: true,
            publicKey: kp.publicKey(),
            signTransaction,
          });

          const tx = await client.claim(
            {
              chest_id: BigInt(reg.id),
              recipient: body.recipient,
              nullifier: hexToBuf(body.nullifierHex),
              proof: {
                a: hexToBuf(body.proof.a),
                b: hexToBuf(body.proof.b),
                c: hexToBuf(body.proof.c),
              },
            },
            {
              fee: inclusion,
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

          // Tope sobre la tx FINAL (recurso simulado + inclusión) antes de firmar: el leeway de 1e8 no puede inflar la fee.
          const resource = resourceFeeOf(tx);
          if (resource === null || resource + BigInt(inclusion) > maxFee) {
            throw new FeeCapError(`claim fee ${resource === null ? "unknown" : resource + BigInt(inclusion)} above the cap ${maxFee}`);
          }

          submitted = true; // from here on the outcome can be unknown (timeout, lost response)
          const sent = await tx.signAndSend();
          return {
            hash: sent.sendTransactionResponse?.hash || (sent as { hash?: string }).hash || "",
            ledger: (sent as { getTransactionResponse?: { ledger?: number } }).getTransactionResponse?.ledger ?? null,
            result: sent.result,
          };
        },
        { write: true },
      );
    const attempt = reg.version === 2 ? attemptV2 : attemptV1;

    const release = c.IS_MAINNET ? reserveFee(c, maxFee) : () => {};
    let sent: Awaited<ReturnType<typeof attempt>>;
    // Inclusión dinámica (mainnet: max(p90 de getFeeStats, 200)); 100 stroops puede no incluirse con congestión.
    const baseInclusion = await withRpcUrl((u) => inclusionFee(new Server(u, { allowHttp: true }), c));
    try {
      try {
        sent = await attempt(baseInclusion.toString());
      } catch (e) {
        if (e instanceof FeeCapError || !/TRY_AGAIN/i.test((e as { message?: string })?.message ?? String(e))) throw e;
        sent = await attempt((baseInclusion > BigInt(10000) ? baseInclusion : BigInt(10000)).toString()); // TRY_AGAIN: sube la inclusión (la fee total sigue bajo el tope)
      }
    } catch (e) {
      if (e instanceof QuotaDenied) {
        if (setClaim?.ok) await setClaim.release(); // nothing was sent
        await lease?.release();
        await gate.release();
        const d = gateDenial(e.reason);
        return NextResponse.json(d.body, { status: d.status, headers: d.retryAfter ? { "retry-after": d.retryAfter } : undefined });
      }
      if (e instanceof FeeCapError) {
        console.warn("claim:", e.message);
        if (setClaim?.ok) await setClaim.release(); // nothing was sent: free the account's set slot
        // also when the cap is hit by the TRY_AGAIN retry: the first attempt was rejected by the network, nothing landed
        await claimQuota?.release().catch(() => undefined);
        await lease?.release();
        await gate.release();
        return NextResponse.json({ error: "claim fee above the relayer cap" }, { status: 503 });
      }
      throw e;
    } finally {
      release();
    }
    const { hash, ledger } = sent;
    await lease?.release(); // confirmed: the channel's sequence number is settled
    // testnet: low-balance alert after each paid claim (structured log + optional webhook); never blocks the reply
    if (!c.IS_MAINNET) after(() => checkRelayerBalance(c, payer.publicKey()).then(() => undefined, () => undefined));

    return NextResponse.json({
      ok: true,
      hash,
      ledger,
      explorer: hash
        ? `${NETWORK.explorerUrl}/tx/${hash}`
        : null,
      result: sent.result,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("claim error", e);
    // El cliente clasifica por código de contrato (#5 usado, #6 prueba inválida…): se devuelve
    // solo ese código, nunca el log de simulación.
    const code = message.match(/Error\(Contract,\s*#(\d+)\)/)?.[1];
    // Set claim marker: free it only when the claim definitely did not happen (nothing was submitted, so a garbage request can't lock someone else's account out, or the
    // contract rejected it). On an ambiguous failure (timeout, lost response) it is kept: the account can
    // retry the SAME chest but not take another one, so a claim that actually landed can't be doubled.
    if (setClaim?.ok && (!submitted || code)) await setClaim.release().catch(() => {});
    // same rule for the sponsored-claim quota: give it back only when the claim definitely did not happen
    if (!submitted || code) await claimQuota?.release().catch(() => {});
    // the channel too: on an ambiguous failure its transaction may still land, so the lease is left to expire
    if (!submitted || code) await lease?.release();
    return NextResponse.json(
      { error: code ? `Error(Contract, #${code})` : "claim failed" },
      { status: 500 },
    );
  }
}
