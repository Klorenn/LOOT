import { Keypair } from "@stellar/stellar-sdk";
import { type NetworkConfig, type NetworkName } from "./config.js";
import { type Kdf } from "./kdf.js";
import { type Asset, type ProveClaimResult } from "./proof.js";
import type { SigningCallback } from "@stellar/stellar-sdk";
export type ClaimChestInput = {
    network: NetworkName | NetworkConfig;
    /** Chest id as stored on-chain in registry v2. */
    chestId?: bigint | number;
    /** Or an app "ref" (V2_REF_OFFSET + id). Exactly one of chestId / chestRef. */
    chestRef?: number;
    answer: string;
    /** Chest salt: OFF-CHAIN (the chest metadata served by the app, `GET /api/chests/{ref}`). */
    salt: bigint | string;
    /** Chest kdf tag, OFF-CHAIN, same metadata. Absent = "v1". */
    kdf?: Kdf | string | null;
    /** Circuit assets: path, URL or bytes. Default: the network's assets (`provingAssets`), i.e. the zkey that matches its verifier. */
    wasm?: Asset;
    zkey?: Asset;
    /** Recipient keypair: signs the claim auth entry and receives the prize. */
    recipientKeypair?: Keypair;
    /** Alternative to a keypair: a G/C address plus a callback that signs the auth-entry preimage. */
    signer?: {
        address: string;
        sign: SigningCallback;
    };
    /** Fee payer / tx source (relayer). If it is not the recipient, the recipient signs the claim auth entry. */
    feePayer?: Keypair;
    contractId?: string;
    rpcUrl?: string;
    /** Called with coarse progress. */
    onStage?: (s: "read" | "prove" | "auth" | "submit") => void;
};
export type ClaimChestResult = {
    hash: string;
    ledger: number | null;
    chestId: bigint;
    groupId: bigint;
    prove: ProveClaimResult;
};
/**
 * Read the chest, derive the answer with its kdf/salt, prove, sign the recipient auth entry, submit.
 * Contract failures throw named errors (AlreadyClaimed, SoldOut, InvalidProof, ...): see `ChestError`.
 */
export declare function claimChest(i: ClaimChestInput): Promise<ClaimChestResult>;
