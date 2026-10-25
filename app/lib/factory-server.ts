import "server-only";
import { keypairSigner, type Signer } from "@chestzk/sdk";

/** Pays/creates/closes as the server creator account (admin-gated routes). */
export function creatorSigner(): Signer | null {
  const secret = process.env.CREATOR_SECRET || process.env.RELAYER_SECRET;
  return secret ? keypairSigner(secret) : null;
}

/**
 * Fee payer for public claims. Deliberately NO fallback to CREATOR_SECRET: the relayer
 * is a separate low-balance key, so a drained relayer never touches the creator funds.
 */
export function relayerSigner(): Signer | null {
  const secret = process.env.RELAYER_SECRET;
  return secret ? keypairSigner(secret) : null;
}
