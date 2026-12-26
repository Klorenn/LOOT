import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Keypair, rpc, scValToNative, Contract, TransactionBuilder, Account, nativeToScVal } from "@stellar/stellar-sdk";
import * as snarkjs from "snarkjs";
import { buildClaimTxWithAuth, prepareClaimAuth, sendAndWait, signClaimAuthEntry } from "@findloot/chest";
import { normalizeAnswer } from "./answer";
import { decodeChestId, encodeChestId } from "./chest-code";
import { eventChain } from "./event-chain";
import { buildEventBody, chestLink, type FormState } from "./event-client";
import { createEvent, createEventChest, openSecrets } from "./event-create";
import { eventKey } from "./event-crypto";
import { memoryKv } from "./event-kv";
import { parseEventInput } from "./event-plan";
import { eventStore, kvLimitStore, newEventCode } from "./event-store";
import { deriveAnswerField } from "./kdf";
import { recipientField } from "./recipient";
import { refOf, splitRef } from "./registry";
import { leaseSigner, memoryLeaseStore } from "./relay-channels";
import { fieldToHex, poseidon2, snarkToContractProof } from "./zk";

/**
 * End-to-end check of event mode against a BOOTSTRAPPED LOCAL NETWORK (scripts/testnet/bootstrap --network local).
 * Skipped unless EVENT_E2E_OUT points at scripts/testnet/out. It runs the code the routes run (lib/event-create.ts
 * over the real lib/event-chain.ts) and then claims like an attendee would after scanning a QR:
 *   1. a 10-chest event: account funded from the pool, 10 create_chest transactions;
 *   2. the QR links, built as the sheet builds them;
 *   3. three attendees claim three chests AT THE SAME TIME, each transaction sourced and paid by its own relayer
 *      channel account (lib/relay-channels.ts): the attendee's balance grows by exactly the prize.
 *
 *   EVENT_E2E_OUT=../scripts/testnet/out pnpm vitest run lib/event-e2e.local.test.ts
 */
const OUT = process.env.EVENT_E2E_OUT;
const ROOT = path.resolve(__dirname, "../..");
const WASM = path.join(ROOT, "circuits/ceremony/release-2026-10-26/app/zk/chest.wasm");
const ZKEY = path.join(ROOT, "circuits/ceremony/multiparty-2026-12/chest_final.zkey");
const XLM = BigInt(10_000_000);

describe.skipIf(!OUT)("event mode on a local network", () => {
  it("creates a 10-chest event and three attendees claim from their QR links through channel accounts", async () => {
    const pub = JSON.parse(readFileSync(path.join(OUT!, "local.json"), "utf8"));
    const secrets = JSON.parse(readFileSync(path.join(OUT!, "local.secrets.json"), "utf8"));
    expect(pub.passphrase).toMatch(/Standalone/); // never a public network
    const server = new rpc.Server(pub.rpcUrl, { allowHttp: true });
    const chain = eventChain({ rpcUrl: pub.rpcUrl, passphrase: pub.passphrase, registry: pub.registryV2, token: pub.xlm, friendbotUrl: pub.friendbotUrl, poolSecret: secrets.eventPool.secret });

    // ---- organizer: the form, as the browser submits it ----
    const answers = Array.from({ length: 10 }, (_, i) => `the sticker under table number ${i + 1}`);
    const form: FormState = {
      title: "Local meetup",
      closes: new Date(Date.now() + 2 * 3600_000).toISOString(),
      rows: answers.map((answer, i) => ({ question: `What is hidden at stop ${i + 1}?`, answer, prize: "0.5", places: "15", hint: "" })),
    };
    const parsed = parseEventInput(await buildEventBody(form), Math.floor(Date.now() / 1000));
    if (!parsed.ok) throw new Error(parsed.error);

    const kv = memoryKv();
    const store = eventStore(kv);
    const key = eventKey({ EVENT_KEY_SECRET: "local-e2e-event-key-secret-0123456789" });
    const organizer = "CORGANIZERLOCALE2E";
    const t0 = Date.now();
    const made = await createEvent({ store, limits: kvLimitStore(kv), chain, key, organizer, input: parsed.input, totalStroops: parsed.totalStroops, code: newEventCode(), now: Date.now() });
    if (!made.ok) throw new Error(`createEvent: ${made.code}`);
    const event = (await store.getEvent(made.code))!;
    const created = [];
    for (let i = 0; i < 10; i++) {
      const r = await createEventChest({ store, chain, key, event, index: i, now: () => Date.now(), refOf: (id) => refOf(2, id), publish: async () => undefined });
      if (!r.ok) throw new Error(`chest ${i}: ${r.code} ${r.message ?? ""}`);
      created.push(r);
    }
    const createSeconds = Math.round((Date.now() - t0) / 1000);
    expect(new Set(created.map((c) => c.ref)).size).toBe(10);
    // asking again creates nothing
    expect((await createEventChest({ store, chain, key, event, index: 3, now: () => Date.now(), refOf: (id) => refOf(2, id), publish: async () => undefined }))).toMatchObject({ ok: true, already: true });

    // ---- the QR sheet ----
    const salts = openSecrets(key, event).salts;
    const links = created.map((c, i) => chestLink("http://localhost:3000", encodeChestId(c.ref), salts[i]));

    const read = async (id: number) => {
      const tx = new TransactionBuilder(new Account(Keypair.random().publicKey(), "0"), { fee: "100", networkPassphrase: pub.passphrase })
        .addOperation(new Contract(pub.registryV2).call("get_chest", nativeToScVal(id, { type: "u64" })))
        .setTimeout(30)
        .build();
      const sim = await server.simulateTransaction(tx);
      if (!rpc.Api.isSimulationSuccess(sim) || !sim.result) throw new Error("get_chest failed");
      return scValToNative(sim.result.retval) as { creator: string; claims: number; max_claims: number; prize: bigint };
    };
    const first = await read(splitRef(created[0].ref).id);
    expect(first).toMatchObject({ creator: event.account, claims: 0, max_claims: 15, prize: XLM / BigInt(2) });

    // ---- attendees: scan a QR, answer, claim. Three at once, each through its own channel account ----
    const channelEnv = { RELAYER_CHANNEL_SECRETS: secrets.channels.map((c: { secret: string }) => c.secret).join(",") };
    const leases = memoryLeaseStore();
    const balance = async (g: string) => {
      const r = await fetch(`${pub.horizonUrl}/accounts/${g}`);
      const j = (await r.json()) as { balances: { asset_type: string; balance: string }[] };
      return BigInt(Math.round(Number(j.balances.find((b) => b.asset_type === "native")!.balance) * 1e7));
    };
    async function attend(n: number) {
      const url = new URL(links[n]);
      const ref = decodeChestId(url.pathname.split("/").pop()!)!;
      const salt = BigInt(/s=(\d+)/.exec(url.hash)![1]);
      const chestId = splitRef(ref).id;
      const attendee = Keypair.random();
      const fb = await fetch(`${pub.friendbotUrl}?addr=${attendee.publicKey()}`);
      if (!fb.ok) throw new Error(`friendbot ${fb.status}`);
      const before = await balance(attendee.publicKey());

      const answer = await deriveAnswerField(normalizeAnswer(answers[n].toUpperCase()), salt, "argon2id-v1");
      const playerSecret = BigInt("0x" + Buffer.from(Keypair.random().rawPublicKey()).toString("hex").slice(0, 60));
      const { proof } = await snarkjs.groth16.fullProve(
        { answer: answer.toString(), salt: salt.toString(), playerSecret: playerSecret.toString(), chestId: String(chestId), recipient: recipientField(attendee.publicKey()).decimal },
        WASM,
        ZKEY,
      );
      const p = snarkToContractProof(proof);
      const args = {
        chestId: BigInt(chestId),
        recipient: attendee.publicKey(),
        nullifier: Buffer.from(fieldToHex(await poseidon2(playerSecret, BigInt(chestId))), "hex"),
        proof: { a: Buffer.from(p.a, "hex"), b: Buffer.from(p.b, "hex"), c: Buffer.from(p.c, "hex") },
      };

      // relayer side, as app/api/claim/route.ts does it
      const lease = await leaseSigner({ c: { IS_MAINNET: false, net: "local" }, relayerSecret: secrets.relayer.secret, publicKeyOf: (s) => Keypair.fromSecret(s).publicKey(), store: leases, env: channelEnv });
      if (!lease.ok) throw new Error("no channel free");
      expect(lease.channel).toBe(true);
      const payer = Keypair.fromSecret(lease.secret);
      const opts = { networkPassphrase: pub.passphrase, contractId: pub.registryV2, source: payer.publicKey(), args };
      const prep = await prepareClaimAuth(server, opts);
      const signed = await signClaimAuthEntry(prep.authEntry, attendee, prep.validUntilLedger, pub.passphrase);
      const { xdr } = await import("@stellar/stellar-sdk");
      const { tx } = await buildClaimTxWithAuth(server, { ...opts, auth: xdr.SorobanAuthorizationEntry.fromXDR(signed, "base64"), instructionLeeway: 100_000_000 });
      tx.sign(payer);
      const sent = await sendAndWait(server, tx);
      await lease.release();
      return { n, chestId, hash: sent.hash, channel: payer.publicKey(), source: tx.source, gained: (await balance(attendee.publicKey())) - before };
    }

    const t1 = Date.now();
    const claims = await Promise.all([attend(0), attend(4), attend(9)]);
    const claimSeconds = Math.round((Date.now() - t1) / 1000);
    for (const c of claims) {
      expect(c.source).toBe(c.channel);
      expect(c.gained).toBe(XLM / BigInt(2)); // exactly the prize: the channel paid the fee
      expect((await read(c.chestId)).claims).toBe(1);
    }
    expect(new Set(claims.map((c) => c.channel)).size).toBe(3);
    const channelKeys = new Set(pub.accounts.channels as string[]);
    for (const c of claims) expect(channelKeys.has(c.channel)).toBe(true);

    // public evidence only: no salts, no secrets (the links carry salts, so only their chest codes are kept)
    const evidence = {
      network: pub.network,
      registryV2: pub.registryV2,
      event: { code: event.code, account: event.account, chests: 10, places: 15, prizeXlm: "0.5", createSeconds },
      chests: created.map((c) => ({ chestId: splitRef(c.ref).id, code: encodeChestId(c.ref), createTx: c.txHash })),
      claims: claims.map((c) => ({ chestId: c.chestId, claimTx: c.hash, sourceChannel: c.channel, attendeeGainedStroops: c.gained.toString() })),
      concurrentClaimSeconds: claimSeconds,
      at: new Date().toISOString(),
    };
    writeFileSync(path.join(OUT!, "local.event.json"), JSON.stringify(evidence, null, 2));
    console.log(JSON.stringify(evidence, null, 2));
  }, 600_000);
});
