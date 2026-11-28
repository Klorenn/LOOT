/**
 * How a chest turns its normalized answer into the circuit's private `answer_field`.
 * - "v1" (or absent): one SHA-256 (numbers as-is). Old chests.
 * - "argon2id-v1": argon2id (19 MiB, t=2, p=1) salted with the chest salt. New registry v2 chests.
 * The tag lives in the chest's off-chain metadata, never on-chain.
 */
export type Kdf = "v1" | "argon2id-v1";
export declare const KDF_ARGON2ID_V1: "argon2id-v1";
export declare class UnknownKdfError extends Error {
    constructor(kdf: string);
}
/** Metadata value -> Kdf. Absent = v1; anything unknown throws (never hash with the wrong scheme). */
export declare function parseKdf(v: unknown): Kdf;
/** Pinned parameters of "argon2id-v1". NEVER change them: a different profile needs a new tag. */
export declare const ARGON2ID_V1: {
    readonly memoryKiB: number;
    readonly iterations: 2;
    readonly parallelism: 1;
    readonly hashLength: 32;
};
/** Chest salt (< 2^248) as 31 big-endian bytes: the argon2id salt. */
export declare function saltBytes(salt: bigint): Uint8Array;
/** argon2id-v1: 32-byte output with the top byte zeroed (248 bits, below the BN254 modulus). */
export declare function argon2idAnswerField(normalized: string, salt: bigint): Promise<bigint>;
/** answer_field for a NORMALIZED answer under `kdf`. Creating and solving both use this. */
export declare function deriveAnswerField(normalized: string, salt: bigint, kdf: Kdf): Promise<bigint>;
