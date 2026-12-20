"use client";

import type { Player } from "./wallet";

/**
 * Browser half of organizer sign-in (see lib/organizer-auth.ts): fetch a server challenge, have the player's
 * passkey sign it (WebAuthn get, scoped to that credential), and post the assertion. The server verifies it
 * against the signer stored on the player's smart wallet and sets the httpOnly session cookie.
 */
const fromB64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const toB64u = (b: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export class OrganizerSignInError extends Error {}

export async function organizerSession(): Promise<string | null> {
  const r = await fetch("/api/organizer/session", { cache: "no-store" });
  return r.ok ? ((await r.json()) as { organizer: string }).organizer : null;
}

export async function organizerSignIn(player: Pick<Player, "kind" | "publicKey" | "keyId">): Promise<string> {
  if (player.kind !== "passkey" || !player.keyId) throw new OrganizerSignInError("Organizers sign in with a passkey wallet.");
  const c = await fetch("/api/organizer/challenge", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  if (!c.ok) throw new OrganizerSignInError(c.status === 429 ? "Too many attempts. Try again in a minute." : "Sign-in is unavailable right now.");
  const { challenge, rpId } = (await c.json()) as { challenge: string; rpId: string };
  const cred = (await navigator.credentials.get({
    publicKey: {
      challenge: fromB64u(challenge) as BufferSource,
      rpId,
      allowCredentials: [{ type: "public-key", id: fromB64u(player.keyId) as BufferSource }],
      userVerification: "preferred",
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new OrganizerSignInError("Passkey prompt was cancelled.");
  const a = cred.response as AuthenticatorAssertionResponse;
  const r = await fetch("/api/organizer/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      contractId: player.publicKey,
      keyId: player.keyId,
      challenge,
      response: { authenticatorData: toB64u(a.authenticatorData), clientDataJSON: toB64u(a.clientDataJSON), signature: toB64u(a.signature) },
    }),
  });
  if (!r.ok) throw new OrganizerSignInError("Sign-in failed. Check that you are using the passkey you created your account with.");
  return ((await r.json()) as { organizer: string }).organizer;
}

export async function organizerSignOut(): Promise<void> {
  await fetch("/api/organizer/session", { method: "DELETE", headers: { "content-type": "application/json" } });
}
