/** Trim, lowercase, strip accents and whitespace. Same rule when creating and solving a chest. */
export declare function normalizeAnswer(answer: string): string;
export declare const bytesToHex: (b: Uint8Array) => string;
export declare function hexToBytes(h: string): Uint8Array;
/** kdf "v1": numbers as-is, text as SHA-256 with the top byte zeroed. No Buffer: runs in the browser. */
export declare function answerToField(answer: string): bigint;
/** Random 31-byte (< 2^248) salt as a field element. */
export declare function randomSalt(): bigint;
