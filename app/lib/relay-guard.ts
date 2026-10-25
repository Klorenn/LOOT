import { Address, xdr } from "@stellar/stellar-sdk";
import { simulateRead } from "./chain";
import { FACTORY, IS_MAINNET, NETWORK, WALLET_WASM_HASH, XLM_SAC } from "./config";
import { withRpc } from "./rpc";
import { checkRelayable, type RelayPolicy, type RelayVerdict } from "./relay-policy";

/** Tope de la fee que el relayer acepta pagar por tx (stroops). Env RELAY_MAX_FEE_STROOPS. */
export const RELAY_MAX_FEE_STROOPS = BigInt(
  Number(process.env.RELAY_MAX_FEE_STROOPS) > 0
    ? process.env.RELAY_MAX_FEE_STROOPS!
    : IS_MAINNET
      ? 200_000_000 // 20 XLM
      : 6_000_000_000, // testnet P29: el rent de una wallet nueva pasa de 4,29e9
);

let wasmCache: { hex: string; at: number } | null = null;
async function chestWasmHex(): Promise<string> {
  if (wasmCache && Date.now() - wasmCache.at < 300_000) return wasmCache.hex;
  const cfg = (await simulateRead(FACTORY.contract, "get_config", [])) as { chest_wasm_hash: Uint8Array };
  const hex = Buffer.from(cfg.chest_wasm_hash).toString("hex");
  wasmCache = { hex, at: Date.now() };
  return hex;
}

const chestCache = new Map<string, boolean>();
/** ¿El contrato corre el wasm de chest-one que la factory despliega? (positivos cacheados). */
export async function isFactoryChest(address: string): Promise<boolean> {
  if (chestCache.get(address)) return true;
  try {
    const key = xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: Address.fromString(address).toScAddress(),
        key: xdr.ScVal.scvLedgerKeyContractInstance(),
        durability: xdr.ContractDataDurability.persistent(),
      }),
    );
    const res = await withRpc((s) => s.getLedgerEntries(key));
    const inst = res.entries[0]?.val.contractData().val().instance();
    const exe = inst?.executable();
    if (!exe || exe.switch().name !== "contractExecutableWasm") return false;
    const ok = exe.wasmHash().toString("hex") === (await chestWasmHex());
    if (ok) chestCache.set(address, true);
    return ok;
  } catch {
    return false;
  }
}

export function relayPolicy(relayerPublicKey?: string): RelayPolicy {
  return {
    factory: FACTORY.contract,
    xlmSac: XLM_SAC,
    walletWasmHashHex: WALLET_WASM_HASH,
    isChest: isFactoryChest,
    relayerPublicKey,
  };
}

/** Valida la tx contra la política y el tope de fee declarada. */
export async function vetRelayTx(xdrB64: string, relayerPublicKey?: string): Promise<RelayVerdict> {
  const v = await checkRelayable(xdrB64, NETWORK.passphrase, relayPolicy(relayerPublicKey));
  // El deploy de wallet llega con la fee "clamped" del cliente: el tope se aplica tras simular (ver route).
  if (v.ok && v.kind !== "wallet_deploy" && v.resourceFee > RELAY_MAX_FEE_STROOPS) {
    return { ok: false, reason: "resource fee above the relayer cap" };
  }
  return v;
}
