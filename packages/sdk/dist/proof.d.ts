import type { Groth16Proof } from "snarkjs";
import { circuitChestId } from "./ids.js";
import { type Kdf } from "./kdf.js";
export type ChestProofHex = {
    a: string;
    b: string;
    c: string;
};
/** snarkjs proof -> wire format of the Soroban verifier (ethereum-uncompressed; G2 coordinates swapped). */
export declare function snarkToContractProof(proof: Pick<Groth16Proof, "pi_a" | "pi_b" | "pi_c">): ChestProofHex;
/** A circuit asset: file path (Node), URL (http/https/file), or the raw bytes. */
export type Asset = string | URL | Uint8Array;
export type ProveClaimInput = {
    answer: string;
    /** Chest salt (decimal field element) from the chest metadata. */
    salt: bigint | string;
    /** The chest's kdf tag; absent = "v1". Unknown tags throw. */
    kdf?: Kdf | string | null;
    /** `Chest.group_id` read from the registry (the circuit's `chestId` input). */
    groupId: bigint | number | string;
    /** G... or C... address that will receive the prize (bound into the proof). */
    recipient: string;
    wasm: Asset;
    zkey: Asset;
    /** Private nullifier seed. Random by default; keep it only if you want a reproducible nullifier. */
    playerSecret?: bigint | string;
    /** Keep snarkjs worker threads alive (default: terminate them in Node so the process can exit). */
    keepWorkers?: boolean;
};
export type ProveClaimResult = {
    /** Contract-ready proof (a: 64 B, b: 128 B, c: 64 B). */
    proof: {
        a: Uint8Array;
        b: Uint8Array;
        c: Uint8Array;
    };
    /** BytesN<32>: Poseidon(playerSecret, groupId). */
    nullifier: Uint8Array;
    /** [fingerprint, nullifier, chestId, recipient], decimal strings. */
    publicSignals: string[];
    fingerprintHex: string;
    nullifierHex: string;
    /** Raw snarkjs proof (for off-chain verification). */
    snarkProof: Groth16Proof;
};
/**
 * Prove knowledge of the answer for a claim. Mirrors the app (app/lib/zk.ts): same circuit inputs
 * (answer, salt, playerSecret, chestId, recipient) and the same public signal order.
 */
export declare function proveClaim(input: ProveClaimInput): Promise<ProveClaimResult>;
export { circuitChestId };
