import { Address, BASE_FEE, Contract, Keypair, Operation, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import type { CreateStatus, EventChain } from "./event-create";

/**
 * The network side of event creation (testnet only): funding the event account and sending create_chest from it.
 * Every parameter is explicit (no request config), so the same code runs against a local network in the e2e check.
 *
 * Funding: `CreateAccount` from the pool account the relayer side holds (EVENT_POOL_SECRET). Without a pool it falls
 * back to Friendbot, which is how a fresh deployment works before the pool is funded.
 */
export type EventChainConfig = {
  rpcUrl: string;
  passphrase: string;
  /** registry v2 contract id */
  registry: string;
  /** prize token (the native XLM SAC) */
  token: string;
  friendbotUrl: string;
  poolSecret?: string;
};

/** Pool secret for this network, or undefined. Mainnet never has one: event mode is a testnet path. */
export function poolSecret(c: { IS_MAINNET: boolean }, env: Record<string, string | undefined> = process.env): string | undefined {
  if (c.IS_MAINNET) return undefined;
  const s = env.EVENT_POOL_SECRET?.trim();
  try {
    return s && Keypair.fromSecret(s) ? s : undefined;
  } catch {
    return undefined;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const TX_TIMEOUT_S = 60;

export function eventChain(c: EventChainConfig): EventChain {
  if (/public global/i.test(c.passphrase)) throw new Error("event mode is not available on mainnet");
  const server = new rpc.Server(c.rpcUrl, { allowHttp: c.rpcUrl.startsWith("http://") });

  /** Sends and waits until the transaction is final. Throws unless it succeeded. */
  async function sendFinal(tx: ReturnType<TransactionBuilder["build"]>): Promise<string> {
    const hash = tx.hash().toString("hex");
    const sent = await server.sendTransaction(tx);
    if (sent.status === "ERROR") throw new Error(`send rejected: ${sent.errorResult?.result().switch().name ?? "error"}`);
    for (let n = 0; n < TX_TIMEOUT_S + 15; n++) {
      await sleep(1000);
      const st = await server.getTransaction(hash).catch(() => null);
      if (st?.status === "SUCCESS") return hash;
      if (st?.status === "FAILED") throw new Error("transaction failed");
    }
    throw new Error("transaction expired");
  }

  return {
    newAccount() {
      const k = Keypair.random();
      return { publicKey: k.publicKey(), secret: k.secret() };
    },

    async fund(dest, stroops) {
      if (!c.poolSecret) {
        const r = await fetch(`${c.friendbotUrl}?addr=${encodeURIComponent(dest)}`);
        if (!r.ok) throw new Error(`friendbot ${r.status}`);
        const j = (await r.json().catch(() => ({}))) as { hash?: string; id?: string };
        return { hash: String(j.hash ?? j.id ?? "friendbot") };
      }
      const pool = Keypair.fromSecret(c.poolSecret);
      const tx = new TransactionBuilder(await server.getAccount(pool.publicKey()), { fee: String(Number(BASE_FEE) * 100), networkPassphrase: c.passphrase })
        .addOperation(Operation.createAccount({ destination: dest, startingBalance: (Number(stroops) / 1e7).toFixed(7) }))
        .setTimeout(TX_TIMEOUT_S)
        .build();
      tx.sign(pool);
      return { hash: await sendFinal(tx) };
    },

    async prepareCreate(i) {
      const kp = Keypair.fromSecret(i.secret);
      const op = new Contract(c.registry).call(
        "create_chest",
        new Address(kp.publicKey()).toScVal(),
        xdr.ScVal.scvBytes(Buffer.from(i.fingerprintHex, "hex")),
        new Address(c.token).toScVal(),
        nativeToScVal(i.prizeStroops, { type: "i128" }),
        nativeToScVal(i.places, { type: "u32" }),
        nativeToScVal(BigInt(i.deadline), { type: "u64" }),
      );
      const raw = new TransactionBuilder(await server.getAccount(kp.publicKey()), { fee: "100000", networkPassphrase: c.passphrase })
        .addOperation(op)
        .setTimeout(TX_TIMEOUT_S)
        .build();
      const tx = await server.prepareTransaction(raw); // simulates: a contract refusal (cap, deadline, token) throws here, before any send
      tx.sign(kp);
      return {
        hash: tx.hash().toString("hex"),
        submit: async () => {
          const sent = await server.sendTransaction(tx);
          if (sent.status === "ERROR") throw new Error(`send rejected: ${sent.errorResult?.result().switch().name ?? "error"}`);
        },
      };
    },

    async createStatus(hash): Promise<CreateStatus> {
      const st = await server.getTransaction(hash);
      if (st.status === "FAILED") return { status: "FAILED" };
      if (st.status !== "SUCCESS") return { status: "NOT_FOUND" };
      // create_chest returns Result<u64>: the new chest id
      const id = st.returnValue ? Number(scValToNative(st.returnValue)) : NaN;
      return Number.isSafeInteger(id) && id > 0 ? { status: "SUCCESS", chestId: id } : { status: "FAILED" };
    },
  };
}
