import { answerToField, bytesToHex } from "./answer.js";
export const KDF_ARGON2ID_V1 = "argon2id-v1";
export class UnknownKdfError extends Error {
    constructor(kdf) {
        super(`This chest uses an answer format ("${kdf}") this version of the SDK does not know. Update @findloot/sdk and retry.`);
        this.name = "UnknownKdfError";
    }
}
/** Metadata value -> Kdf. Absent = v1; anything unknown throws (never hash with the wrong scheme). */
export function parseKdf(v) {
    if (v === undefined || v === null || v === "v1")
        return "v1";
    if (v === KDF_ARGON2ID_V1)
        return KDF_ARGON2ID_V1;
    throw new UnknownKdfError(String(v));
}
/** Pinned parameters of "argon2id-v1". NEVER change them: a different profile needs a new tag. */
export const ARGON2ID_V1 = { memoryKiB: 19 * 1024, iterations: 2, parallelism: 1, hashLength: 32 };
/** Chest salt (< 2^248) as 31 big-endian bytes: the argon2id salt. */
export function saltBytes(salt) {
    if (salt < 0n || salt >= 1n << 248n)
        throw new Error("salt out of range");
    const hex = salt.toString(16).padStart(62, "0");
    return Uint8Array.from(hex.match(/../g), (h) => parseInt(h, 16));
}
/** argon2id-v1: 32-byte output with the top byte zeroed (248 bits, below the BN254 modulus). */
export async function argon2idAnswerField(normalized, salt) {
    if (!normalized)
        throw new Error("empty answer");
    const { argon2id } = await import("hash-wasm");
    const out = await argon2id({
        password: new TextEncoder().encode(normalized),
        salt: saltBytes(salt),
        parallelism: ARGON2ID_V1.parallelism,
        iterations: ARGON2ID_V1.iterations,
        memorySize: ARGON2ID_V1.memoryKiB,
        hashLength: ARGON2ID_V1.hashLength,
        outputType: "binary",
    });
    const b = Uint8Array.from(out);
    b[0] = 0;
    return BigInt("0x" + bytesToHex(b));
}
/** answer_field for a NORMALIZED answer under `kdf`. Creating and solving both use this. */
export async function deriveAnswerField(normalized, salt, kdf) {
    if (kdf === "v1")
        return answerToField(normalized);
    if (kdf === KDF_ARGON2ID_V1)
        return argon2idAnswerField(normalized, salt);
    throw new UnknownKdfError(String(kdf));
}
