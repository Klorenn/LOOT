import { Address, hash } from "@stellar/stellar-sdk";
import { bytesToHex } from "./answer.js";

export type RegistryVersion = 1 | 2;

/** Both registries count from 1, so apps keep one "ref": v1 = plain id, v2 = V2_REF_OFFSET + id. */
export const V2_REF_OFFSET = 1_000_000_000;

export function refOf(version: RegistryVersion, id: number): number {
  if (!Number.isSafeInteger(id) || id < 0 || id >= V2_REF_OFFSET) throw new Error(`bad chest id ${id}`);
  return version === 2 ? V2_REF_OFFSET + id : id;
}

export function splitRef(ref: number): { version: RegistryVersion; id: number } {
  if (!Number.isSafeInteger(ref) || ref < 0) throw new Error(`bad chest ref ${ref}`);
  return ref >= V2_REF_OFFSET ? { version: 2, id: ref - V2_REF_OFFSET } : { version: 1, id: ref };
}

/** `Chest.group_id` on v2 (the set id for set chests), the chest id on v1. */
export function groupIdOf(chest: { id: number; groupId?: number | null }): number {
  return chest.groupId ?? chest.id;
}

/**
 * Decimal string for the circuit `chestId` input. v2 REQUIRES the on-chain `group_id` (null = not read yet:
 * guessing the chest id would be wrong for set chests). v1 has none: its id.
 */
export function circuitChestId(ref: number, groupId: number | bigint | null | undefined): string | null {
  const { version, id } = splitRef(ref);
  if (version === 2) return groupId === undefined || groupId === null ? null : String(groupId);
  return String(id);
}

/** Matches `field_from_address` in the contract: sha256(xdr(ScVal::Address)) with byte 0 zeroed. */
export function recipientField(accountId: string): { hex: string; decimal: string } {
  const arr = Uint8Array.from(hash(Address.fromString(accountId).toScVal().toXDR()));
  arr[0] = 0;
  const hex = bytesToHex(arr);
  return { hex, decimal: BigInt("0x" + hex).toString() };
}
