/** Registry v2 contract error codes (contracts/chest/src/lib.rs). */
export declare const CONTRACT_ERRORS: Record<number, {
    name: string;
    message: string;
}>;
/** A registry error with a stable `name` (AlreadyClaimed, SoldOut, InvalidProof, ...) and the contract `code`. */
export declare class ChestError extends Error {
    readonly code: number | null;
    readonly cause?: unknown;
    constructor(name: string, message: string, code: number | null, cause?: unknown);
}
/** `Error(Contract, #N)` anywhere in a thrown value, or null. */
export declare function contractErrorCode(e: unknown): number | null;
/**
 * The registry error behind a thrown value, or null. Matches `Error(Contract, #N)` anywhere in the message, or
 * (the generated bindings' `unwrap()` throws `Error("ChestNotFound")`) a message that IS a known error name.
 */
export declare function tryChestError(e: unknown): ChestError | null;
/** Map any thrown value to a named ChestError (unknown ones stay "ChestError" with the original message). */
export declare function toChestError(e: unknown): ChestError;
