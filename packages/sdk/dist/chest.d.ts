import { NETWORK } from "./config.js";
import { type ChainOpts, type Signer } from "./chain.js";
import { type CircuitArtifacts } from "./zk.js";
export type SdkOpts = ChainOpts & {
    /** Override the factory address (default: CONTRACTS.factory). */
    factory?: string;
};
export type FactoryConfig = {
    admin: string;
    treasury: string;
    chestWasmHash: string;
    verifier: string;
    token: string;
    creationFee: bigint;
    dailyFeeBps: number;
    maxDurationDays: number;
};
export declare function getFactoryConfig(o?: SdkOpts): Promise<FactoryConfig>;
export type CreateQuote = {
    /** amount x slots, locked in the chest */
    prizeXlm: string;
    creationFeeXlm: string;
    /** simple upper bound: dailyFeeBps/10000 x days x prize (compounding is slightly lower) */
    feeReserveXlm: string;
    /** network fee estimate from simulation (resource fee + inclusion), or a fallback */
    networkEstimateXlm: string;
    networkEstimateFromSimulation: boolean;
    /** prize + creation fee + fee reserve + network estimate */
    totalXlm: string;
    dailyFeeBps: number;
    durationDays: number;
};
export type CreateParams = {
    question: string;
    answer: string;
    amountPerSlotXlm: number | string;
    slots: number;
    durationDays: number;
};
/**
 * Breakdown to show BEFORE signing. Pass `creator` (the G… that will pay) to get a
 * simulated network cost; without it a conservative fallback is used.
 */
export declare function quoteCreate(p: Omit<CreateParams, "question" | "answer"> & {
    question?: string;
    answer?: string;
    creator?: string;
}, o?: SdkOpts): Promise<CreateQuote>;
export declare function createChest(p: CreateParams & {
    signer: Signer;
} & SdkOpts): Promise<{
    chestAddress: string;
    txHash: string;
    fingerprintHex: string;
}>;
/**
 * Same as createChest but with a precomputed fingerprint (hex), so the answer never
 * leaves the browser when a server signs/submits the transaction.
 */
export declare function createChestFromFingerprint(p: Omit<CreateParams, "answer"> & {
    fingerprintHex: string;
    signer: Signer;
} & SdkOpts): Promise<{
    chestAddress: string;
    txHash: string;
    fingerprintHex: string;
}>;
export type Chest = {
    address: string;
    creator: string;
    question: string;
    fingerprintHex: string;
    token: string;
    treasury: string;
    verifier: string;
    amountPerSlot: bigint;
    amountPerSlotXlm: string;
    slots: number;
    claims: number;
    slotsLeft: number;
    expiry: Date;
    lastFeeTs: number;
    dailyFeeBps: number;
    closed: boolean;
    expired: boolean;
    /** live token balance of the chest (stroops) */
    balance: bigint;
    balanceXlm: string;
    /** unclaimed prize (stroops); fees never touch it */
    prizePool: bigint;
    /** prepaid fees not yet charged (stroops); unused part is refunded on close */
    feeReserve: bigint;
};
export declare function getChest(address: string, o?: ChainOpts): Promise<Chest>;
/** All chest contract addresses created by the factory (oldest first). */
export declare function listChests(o?: SdkOpts): Promise<string[]>;
export type ClaimParams = {
    chestAddress: string;
    answer: string;
    /** G… or C… that receives the prize (bound into the proof). */
    recipient: string;
    /** Pays the tx fee. For gasless/passkey flows give a relayer-backed signer with `submit`. */
    signer: Signer;
    /**
     * Secret behind the nullifier (nullifier = Poseidon(playerSecret, chestId)).
     * Default: a fresh random secret, returned by `claim` so the caller can store it.
     * NOTE: the circuit does not bind playerSecret to the recipient, so this does NOT
     * limit claims per person: anyone who knows the answer can claim several slots with
     * different secrets. The nullifier only stops replaying the same proof.
     */
    playerSecret?: bigint;
    /** Legacy chests only: override the salt (default derives from the question). */
    salt?: bigint;
    circuit?: CircuitArtifacts;
} & SdkOpts;
/** Random 248-bit secret (fits the BN254 field). Keep it if you need to prove the same nullifier again. */
export declare function randomPlayerSecret(): bigint;
export declare class WrongAnswerError extends Error {
    constructor();
}
/**
 * Generates the Groth16 proof client-side and submits `claim`.
 * The winner always receives exactly amount_per_slot (fees come from the reserve only).
 */
export declare function claim(p: ClaimParams): Promise<{
    txHash: string;
    nullifierHex: string;
    playerSecret: bigint;
}>;
/**
 * Submit an already generated proof (e.g. a server relayer receiving it from the browser).
 * The recipient signs nothing; `signer` only pays the fee.
 */
export declare function submitClaim(p: {
    chestAddress: string;
    recipient: string;
    nullifierHex: string;
    proof: {
        a: string;
        b: string;
        c: string;
    };
    signer: Signer;
} & ChainOpts): Promise<{
    txHash: string;
}>;
/** Creator only. Charges due fees and refunds the remaining balance to the creator. */
export declare function close(p: {
    chestAddress: string;
    signer: Signer;
} & ChainOpts): Promise<{
    txHash: string;
    refundedStroops: bigint;
    refundedXlm: string;
}>;
/** Public: charge the daily fees already due (anyone can call). */
export declare function accrueFees(p: {
    chestAddress: string;
    signer: Signer;
} & ChainOpts): Promise<{
    txHash: string;
    feeStroops: bigint;
}>;
export { NETWORK };
