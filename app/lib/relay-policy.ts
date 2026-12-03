import { isChestAllowed } from "./chest-allow";
import { refOf } from "./registry";
import { Address, FeeBumpTransaction, Transaction, TransactionBuilder, scValToNative, xdr } from "@stellar/stellar-sdk";

/**
 * Política del relayer (/api/passkey/send): el servidor paga la fee, así que SOLO retransmite
 * transacciones que invocan NUESTRO contrato registro. Sin imports locales: se testea con vitest.
 *
 *  - registry: create_chest (autorizado por su creador; token = XLM SAC; en mainnet con topes de premio y
 *    plazo) | claim | close_chest (solo cofres cuyo token on-chain es el XLM SAC y, en mainnet, de la lista)
 *  - SAC del XLM: transfer cuyo `from` es la wallet que autoriza la tx (credencial de address)
 *  - deploy de la wallet passkey (CreateContract) con el wasm canónico
 * Una sola operación, sin auth de source-account, sin fee-bump.
 */
export type RelayPolicy = {
  registry: string;
  /** Registry v2 (create_set / create_chest_in_set exist only here). Absent = v2 not configured: nothing for it is relayed. */
  registryV2?: string;
  xlmSac: string;
  walletWasmHashHex: string;
  /** Cuenta del relayer: ninguna tx puede usarla como fuente (op o tx). */
  relayerPublicKey?: string;
  /** Token y creador del cofre leídos on-chain (null = el cofre no existe). `id` es un ref (lib/registry.ts). */
  chestInfo: (id: number) => Promise<{ token: string; creator: string } | null>;
  /** Mainnet: ids habilitados y creadores aprobados. `allow` ausente (testnet) = sin restricción. */
  allow?: { ids: readonly number[] | null; creators: readonly string[] };
  /** Solo mainnet: topes de create_chest. Sin esto (testnet) no hay topes de premio ni de plazo. */
  createLimits?: { maxPrizeStroops: bigint; maxTotalStroops: bigint; maxDeadlineSecs: number; nowSec: number };
  /** Mainnet with registry v2 configured: open self-serve use of v2 (creator allowlist and chest allow-list do not apply to it). */
  openV2?: boolean;
  /** Caps for registry v2 creations (v1 keeps `createLimits`: the mainnet beta caps). Absent = `createLimits` for both. */
  createLimitsV2?: { maxPrizeStroops: bigint; maxTotalStroops: bigint; maxDeadlineSecs: number; nowSec: number };
};

/** Stroops still claimable in open chests: unclaimed prize x remaining claims, skipping closed / expired / exhausted ones. */
export function openExposureStroops(
  chests: readonly { prize: bigint; maxClaims: number; claims: number; deadline: number; closed: boolean }[],
  nowSec: number,
): bigint {
  let total = BigInt(0);
  for (const c of chests) {
    if (c.closed || c.claims >= c.maxClaims) continue;
    if (c.deadline && c.deadline < nowSec) continue;
    total += c.prize * BigInt(c.maxClaims - c.claims);
  }
  return total;
}

export type RelayVerdict =
  | {
      ok: true;
      kind: "create_chest" | "claim" | "close_chest" | "transfer" | "wallet_deploy";
      resourceFee: bigint;
      /** create_chest / create_chest_in_set / create_set: who authorizes it. */
      creator?: string;
      /** create_set (allocates an id, funds nothing): rate-limited per creator by the route. */
      isSet?: boolean;
      /** Registry v2 chest creations only: stroops the new chest locks (prize x claims). The exposure soft stop uses it. */
      fundingStroops?: bigint;
      /** Same creations: the chest fingerprint (hex), used to match the pending exposure entry to the chest once it is on chain. */
      fingerprintHex?: string;
    }
  | { ok: false; reason: string; code?: "exposure_limit" | "exposure_unavailable" };

/**
 * Mainnet soft stop on the protocol's open funds, applied by the route AFTER the persistent gate and the relayer
 * balance check (it reads the chain): exposure + the new chest's funding must stay <= limitStroops. If the exposure
 * cannot be read the creation is refused (fail closed). Only relayed registry v2 creation is limited; claims never are.
 * Accepted limits (docs/MAINNET-REGISTRY.md): check-then-act race between concurrent creations (soft stop), and
 * anyone can lock capital up to the limit by funding chests directly on the contract.
 */
export async function checkExposure(
  fundingStroops: bigint,
  e: { limitStroops: bigint; read: () => Promise<bigint> },
): Promise<{ ok: true } | { ok: false; reason: string; code: "exposure_limit" | "exposure_unavailable" }> {
  let current: bigint;
  try {
    current = await e.read();
  } catch {
    return { ok: false, reason: "open exposure cannot be computed right now, try again later", code: "exposure_unavailable" };
  }
  if (current + fundingStroops > e.limitStroops)
    return { ok: false, reason: "the open-funds limit of LOOT is reached, try again later", code: "exposure_limit" };
  return { ok: true };
}

const no = (reason: string): RelayVerdict => ({ ok: false, reason });

const scAddress = (v: xdr.ScVal): string | null => {
  try {
    return v.switch().name === "scvAddress" ? Address.fromScVal(v).toString() : null;
  } catch {
    return null;
  }
};

/** Direcciones que autorizan la tx con credenciales de address (la wallet del usuario). */
function authorizers(auth: xdr.SorobanAuthorizationEntry[]): Set<string> {
  const out = new Set<string>();
  for (const e of auth) {
    const c = e.credentials();
    // passkey-kit 0.19 firma con credenciales address-bound (CAP-0071): V2 y with-delegates, además de la V1.
    const ac =
      c.switch().name === "sorobanCredentialsAddress"
        ? c.address()
        : c.switch().name === "sorobanCredentialsAddressV2"
          ? c.addressV2()
          : c.switch().name === "sorobanCredentialsAddressWithDelegates"
            ? c.addressWithDelegates().addressCredentials()
            : null;
    if (ac) out.add(Address.fromScAddress(ac.address()).toString());
  }
  return out;
}

export function declaredResourceFee(tx: Transaction): bigint {
  const ext = tx.toEnvelope().v1().tx().ext();
  return ext.switch() === 1 ? BigInt(ext.sorobanData().resourceFee().toString()) : BigInt(0);
}

export async function checkRelayable(xdrB64: string, passphrase: string, p: RelayPolicy): Promise<RelayVerdict> {
  let parsed: Transaction | FeeBumpTransaction;
  try {
    parsed = TransactionBuilder.fromXDR(xdrB64, passphrase);
  } catch {
    return no("invalid transaction");
  }
  if (parsed instanceof FeeBumpTransaction) return no("fee-bump envelopes are not relayed");
  const tx = parsed;
  if (tx.operations.length !== 1) return no("exactly one operation is allowed");
  if (p.relayerPublicKey && tx.source === p.relayerPublicKey) return no("relayer account cannot be the source");
  const op = tx.operations[0];
  if (op.type !== "invokeHostFunction") return no("only Soroban invocations are relayed");
  if (op.source && p.relayerPublicKey && op.source === p.relayerPublicKey) return no("relayer account cannot be the source");
  const auth = op.auth ?? [];
  if (auth.some((a) => a.credentials().switch().name === "sorobanCredentialsSourceAccount")) {
    return no("source-account authorization is not allowed");
  }
  const resourceFee = declaredResourceFee(tx);
  const fn = op.func;

  if (fn.switch().name === "hostFunctionTypeCreateContract" || fn.switch().name === "hostFunctionTypeCreateContractV2") {
    const args = fn.switch().name === "hostFunctionTypeCreateContract" ? fn.createContract() : fn.createContractV2();
    const exe = args.executable();
    if (exe.switch().name !== "contractExecutableWasm") return no("only wasm contracts can be deployed");
    if (exe.wasmHash().toString("hex") !== p.walletWasmHashHex.toLowerCase()) return no("wasm hash is not the Loot wallet");
    return { ok: true, kind: "wallet_deploy", resourceFee };
  }

  if (fn.switch().name !== "hostFunctionTypeInvokeContract") return no("host function not allowed");
  const inv = fn.invokeContract();
  const contract = Address.fromScAddress(inv.contractAddress()).toString();
  const method = inv.functionName().toString();
  const args = inv.args();

  const isV2 = !!p.registryV2 && contract === p.registryV2;
  if (contract === p.registry || isV2) {
    // registry v2 only: allocate a set. Same rule as create_chest: authorized by the creator, approved creator on mainnet.
    if (method === "create_set" && isV2) {
      const creator = args[0] ? scAddress(args[0]) : null;
      if (!creator || !authorizers(auth).has(creator)) return no("create_set must be authorized by its creator");
      if (args.length !== 1) return no("create_set: unexpected arguments");
      if (p.allow && !(isV2 && p.openV2) && !p.allow.creators.includes(creator)) return no("create_set: creator is not approved on mainnet");
      return { ok: true, kind: "create_chest", resourceFee, creator, isSet: true };
    }
    if (method === "create_chest" || (method === "create_chest_in_set" && isV2)) {
      // create_chest(creator, fingerprint, token, prize, max_claims, deadline); create_chest_in_set adds `set_id` after creator
      const o = method === "create_chest" ? 0 : 1;
      const creator = args[0] ? scAddress(args[0]) : null;
      if (!creator || !authorizers(auth).has(creator)) return no(`${method} must be authorized by its creator`);
      if (args.length !== 6 + o) return no(`${method}: unexpected arguments`);
      if (p.allow && !(isV2 && p.openV2) && !p.allow.creators.includes(creator)) return no(`${method}: creator is not approved on mainnet`);
      let token: string, prize: bigint, claims: number, deadline: bigint, fingerprintHex: string | undefined;
      try {
        const fp = scValToNative(args[1 + o]) as unknown;
        fingerprintHex = fp instanceof Uint8Array && fp.length === 32 ? Buffer.from(fp).toString("hex") : undefined;
        token = scAddress(args[2 + o]) ?? "";
        prize = BigInt(scValToNative(args[3 + o]) as bigint);
        claims = Number(scValToNative(args[4 + o]));
        deadline = BigInt(scValToNative(args[5 + o]) as bigint);
      } catch {
        return no(`${method}: unreadable arguments`);
      }
      if (token !== p.xlmSac) return no(`${method}: the prize token must be native XLM`);
      const L = isV2 && p.createLimitsV2 ? p.createLimitsV2 : p.createLimits;
      if (L) {
        if (prize > L.maxPrizeStroops) return no(`${method}: prize per claim above the cap`);
        if (prize * BigInt(claims) > L.maxTotalStroops) return no(`${method}: total prize above the cap`);
        if (deadline <= BigInt(L.nowSec)) return no(`${method}: the deadline must be in the future`);
        if (deadline > BigInt(L.nowSec + L.maxDeadlineSecs)) return no(`${method}: deadline too far away`);
      }
      return {
        ok: true,
        kind: "create_chest",
        resourceFee,
        creator,
        ...(isV2 ? { fundingStroops: prize * BigInt(claims), fingerprintHex } : {}),
      };
    }
    if (method === "claim" || method === "close_chest") {
      let id: number;
      try {
        id = Number(scValToNative(args[0]));
        // the app identifies a chest by a ref (lib/registry.ts): v1 keeps its id, v2 ids are offset
        if (isV2) id = refOf(2, id);
      } catch {
        return no(`${method}: unreadable chest id`);
      }
      if (!Number.isSafeInteger(id) || id < 1) return no(`${method}: bad chest id`);
      const info = await p.chestInfo(id);
      if (info === null) return no(`${method}: chest ${id} not found`);
      if (info.token !== p.xlmSac) return no(`${method}: chest ${id} does not pay native XLM`);
      // mainnet: id habilitado O creador ON-CHAIN aprobado (cualquiera puede crear el cofre #1 en el registro público)
      if (p.allow && !(isV2 && p.openV2) && !isChestAllowed({ restricted: true, ids: p.allow.ids, creators: p.allow.creators }, id, info.creator))
        return no(`${method}: chest ${id} is not enabled on mainnet`);
      return { ok: true, kind: method, resourceFee };
    }
    return no(`registry.${method} is not relayed`);
  }

  if (contract === p.xlmSac) {
    if (method !== "transfer") return no(`token.${method} is not relayed`);
    const from = args[0] ? scAddress(args[0]) : null;
    if (!from || !authorizers(auth).has(from)) return no("transfer must be authorized by its sender");
    return { ok: true, kind: "transfer", resourceFee };
  }

  return no("contract or function not allowed");
}
