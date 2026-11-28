import { type Kdf } from "./kdf.js";
export declare function poseidon2(a: bigint, b: bigint): Promise<bigint>;
export declare function fieldToHex(fe: bigint | string): string;
/**
 * Fingerprint = Poseidon(answerField, salt): what `create_chest` stores. Normalizes the answer first and derives
 * the field with `kdf` (default "v1"; new registry v2 chests should use "argon2id-v1").
 */
export declare function fingerprintAnswer(answer: string, salt: bigint | string, kdf?: Kdf): Promise<{
    fingerprintHex: string;
    normalized: string;
}>;
