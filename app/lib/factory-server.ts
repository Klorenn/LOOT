import "server-only";
import { keypairSigner, type Signer } from "@chestzk/sdk";

/** Pays/creates/closes as the server creator account (admin-gated routes). */
export function creatorSigner(): Signer | null {
  const secret = process.env.CREATOR_SECRET || process.env.RELAYER_SECRET;
  return secret ? keypairSigner(secret) : null;
}

/** Fee payer for claims (recipient signs nothing). */
export function relayerSigner(): Signer | null {
  const secret = process.env.RELAYER_SECRET || process.env.CREATOR_SECRET;
  return secret ? keypairSigner(secret) : null;
}
