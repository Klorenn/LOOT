"use client";

import { useEffect, useState } from "react";
import { useSession } from "@/lib/session";
import { organizerSession, organizerSignIn, organizerSignOut } from "@/lib/organizer-client";
import { EventForm } from "./event-form";

export function OrganizerGate() {
  const { ready, player, connect } = useSession();
  const [organizer, setOrganizer] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    organizerSession()
      .then(setOrganizer)
      .catch(() => setOrganizer(null))
      .finally(() => setChecked(true));
  }, []);

  async function signIn() {
    setBusy(true);
    setError(null);
    try {
      const p = player?.kind === "passkey" && player.keyId ? player : await connect("passkey-existing");
      setOrganizer(await organizerSignIn(p));
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await organizerSignOut();
    setOrganizer(null);
  }

  if (!ready || !checked) return null;

  if (organizer) {
    return (
      <div className="space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="font-mono text-[12px] text-[var(--dim)]">
            Signed in as {organizer.slice(0, 6)}…{organizer.slice(-6)}
          </p>
          <button type="button" onClick={signOut} className="btn-landing btn-landing-s btn-landing-sm">
            Sign out
          </button>
        </div>
        <EventForm />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <button type="button" onClick={signIn} disabled={busy} className="btn-landing btn-landing-p">
        {busy ? "Waiting for your passkey…" : "Sign in with your passkey"}
      </button>
      {error ? (
        <p role="alert" className="text-[14px] text-[var(--red)]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
