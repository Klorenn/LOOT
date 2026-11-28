/** Registry v2 contract error codes (contracts/chest/src/lib.rs). */
export const CONTRACT_ERRORS: Record<number, { name: string; message: string }> = {
  1: { name: "ChestNotFound", message: "This chest doesn't exist." },
  2: { name: "ChestClosed", message: "This chest is closed." },
  3: { name: "ChestExpired", message: "This chest has expired." },
  4: { name: "SoldOut", message: "All the prizes of this chest were already claimed." },
  5: { name: "NullifierUsed", message: "This proof was already used to claim." },
  6: { name: "InvalidProof", message: "The proof was rejected. Check the answer, salt and kdf." },
  7: { name: "NotCreator", message: "Only the creator of this chest can do that." },
  8: { name: "StillActive", message: "This chest is still active. It can be closed after it expires." },
  9: { name: "BadAmounts", message: "The prize or number of claims is not valid." },
  12: { name: "NotSetOwner", message: "Only the owner of this set can add chests to it." },
  13: { name: "SetNotFound", message: "This set doesn't exist." },
  14: { name: "WrongToken", message: "This registry only pays XLM." },
  15: { name: "BadDeadline", message: "The deadline must be in the future and at most 30 days from now." },
  16: { name: "AlreadyClaimed", message: "This address already claimed from this chest/set." },
  17: { name: "FundingCapExceeded", message: "A chest can hold at most 50 XLM in total (prize x claims)." },
};

/** A registry error with a stable `name` (AlreadyClaimed, SoldOut, InvalidProof, ...) and the contract `code`. */
export class ChestError extends Error {
  readonly code: number | null;
  readonly cause?: unknown;
  constructor(name: string, message: string, code: number | null, cause?: unknown) {
    super(message);
    this.name = name;
    this.code = code;
    this.cause = cause;
  }
}

/** `Error(Contract, #N)` anywhere in a thrown value, or null. */
export function contractErrorCode(e: unknown): number | null {
  const m = (e instanceof Error ? e.message : String(e)).match(/Error\(Contract,\s*#(\d+)\)/);
  return m ? Number(m[1]) : null;
}

/**
 * The registry error behind a thrown value, or null. Matches `Error(Contract, #N)` anywhere in the message, or
 * (the generated bindings' `unwrap()` throws `Error("ChestNotFound")`) a message that IS a known error name.
 */
export function tryChestError(e: unknown): ChestError | null {
  if (e instanceof ChestError) return e;
  const msg = e instanceof Error ? e.message : String(e);
  let code = contractErrorCode(e);
  if (code === null) {
    const m = msg.trim().replace(/^Error:\s*/, "");
    const hit = Object.entries(CONTRACT_ERRORS).find(([, v]) => v.name === m);
    if (hit) code = Number(hit[0]);
  }
  const known = code !== null ? CONTRACT_ERRORS[code] : undefined;
  return known ? new ChestError(known.name, known.message, code, e) : null;
}

/** Map any thrown value to a named ChestError (unknown ones stay "ChestError" with the original message). */
export function toChestError(e: unknown): ChestError {
  return tryChestError(e) ?? new ChestError("ChestError", e instanceof Error ? e.message : String(e), contractErrorCode(e), e);
}
