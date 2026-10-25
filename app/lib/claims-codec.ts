import { Address, scValToNative, xdr } from "@stellar/stellar-sdk";

/**
 * Formato del índice durable de eventos (Vercel Blob). Sin imports locales para poder testearlo
 * con node:test (lib/claims-codec.test.mjs). Los eventos se guardan crudos (XDR base64) y se
 * reconstruyen con la forma de rpc.Api.EventResponse, así el parseo de lib/chain.ts no cambia.
 */
export type IndexedEvent = {
  id: string;
  kind: "claimed" | "created";
  contractId: string;
  ledger: number;
  closedAt: string;
  txHash: string;
  topic: string[];
  value: string;
};

export type IndexCursor = {
  /** último ledger escaneado por completo */
  lastLedger: number;
  /** primer ledger cubierto por el índice (borde de la ventana de retención al arrancar) */
  firstLedger: number;
  updatedAt: string;
};

type RawEvent = {
  id: string;
  ledger: number;
  ledgerClosedAt: string;
  txHash: string;
  contractId?: { toString(): string } | string;
  topic: xdr.ScVal[];
  value: xdr.ScVal;
};

export function encodeEvent(kind: IndexedEvent["kind"], ev: RawEvent): IndexedEvent {
  return {
    id: ev.id,
    kind,
    contractId: ev.contractId ? String(ev.contractId.toString()) : "",
    ledger: ev.ledger,
    closedAt: ev.ledgerClosedAt,
    txHash: ev.txHash,
    topic: ev.topic.map((t) => t.toXDR("base64")),
    value: ev.value.toXDR("base64"),
  };
}

/** Misma forma que rpc.Api.EventResponse para los campos que lee lib/chain.ts. */
export function decodeEvent(e: IndexedEvent) {
  return {
    id: e.id,
    type: "contract" as const,
    ledger: e.ledger,
    ledgerClosedAt: e.closedAt,
    txHash: e.txHash,
    contractId: e.contractId,
    topic: e.topic.map((t) => xdr.ScVal.fromXDR(t, "base64")),
    value: xdr.ScVal.fromXDR(e.value, "base64"),
    inSuccessfulContractCall: true,
  };
}

/**
 * Un `claimed` solo vale si lo emitió el propio cofre al que se refiere: la factory pone su
 * dirección en topic[1]; el legacy pone un id u64 y solo vale si lo emitió el registro.
 * Sin esto, cualquier contrato podría publicar un `claimed` falso con un topic copiado.
 */
export function keepClaimed(contractId: string, topic1: xdr.ScVal | undefined, legacyContract: string): boolean {
  if (!topic1 || !contractId) return false;
  try {
    const key = scValToNative(topic1);
    if (typeof key === "string") return key === contractId && Address.fromString(key).toString() === contractId;
    return !!legacyContract && contractId === legacyContract;
  } catch {
    return false;
  }
}

/** Une listas de rangos sin duplicados (por id), ordenadas por ledger. */
export function mergeEvents(lists: IndexedEvent[][]): IndexedEvent[] {
  const byId = new Map<string, IndexedEvent>();
  for (const l of lists) for (const e of l) byId.set(e.id, e);
  return [...byId.values()].sort((a, b) => a.ledger - b.ledger || (a.id < b.id ? -1 : 1));
}

export const rangeKey = (from: number, to: number) => `index/claims/${String(from).padStart(10, "0")}-${String(to).padStart(10, "0")}.json`;
export const CURSOR_KEY = "index/claims/cursor.json";
