export type RegistryVersion = 1 | 2;
/** Both registries count from 1, so apps keep one "ref": v1 = plain id, v2 = V2_REF_OFFSET + id. */
export declare const V2_REF_OFFSET = 1000000000;
export declare function refOf(version: RegistryVersion, id: number): number;
export declare function splitRef(ref: number): {
    version: RegistryVersion;
    id: number;
};
/** `Chest.group_id` on v2 (the set id for set chests), the chest id on v1. */
export declare function groupIdOf(chest: {
    id: number;
    groupId?: number | null;
}): number;
/**
 * Decimal string for the circuit `chestId` input. v2 REQUIRES the on-chain `group_id` (null = not read yet:
 * guessing the chest id would be wrong for set chests). v1 has none: its id.
 */
export declare function circuitChestId(ref: number, groupId: number | bigint | null | undefined): string | null;
/** Matches `field_from_address` in the contract: sha256(xdr(ScVal::Address)) with byte 0 zeroed. */
export declare function recipientField(accountId: string): {
    hex: string;
    decimal: string;
};
