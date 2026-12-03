"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChestSolve } from "@/app/chest/[code]/chest-solve";
import { useNet } from "@/components/network-provider";
import { switchNetwork, type Net } from "@/lib/network";
import { buildResult, networkSwitchPrompt, postResult, type WidgetStatus } from "@/lib/widget-popup";

const CLOSE_AFTER_MS = 2000;

export function WidgetClaim({
  chestRef,
  chestId,
  hostOrigin,
  nonce,
  dev,
  requestedNet,
}: {
  chestRef: string;
  chestId: number | null;
  hostOrigin: string | null;
  nonce: string | null;
  dev: boolean;
  /** Network the embedding widget asked for; the popup only switches after the player presses the button. */
  requestedNet: Net | null;
}) {
  const { net } = useNet();
  const switchPrompt = networkSwitchPrompt(requestedNet, net);
  // Messaging only when we were opened by a window AND the host origin and nonce validated.
  const [messaging, setMessaging] = useState<boolean | null>(null);
  const [done, setDone] = useState<WidgetStatus | null>(null);
  const sent = useRef(false);

  useEffect(() => {
    setMessaging(Boolean(window.opener && hostOrigin && nonce));
  }, [hostOrigin, nonce]);

  const send = useCallback(
    (status: WidgetStatus, extra: { txHash?: string; error?: string } = {}) => {
      if (sent.current || !hostOrigin || !nonce) return;
      sent.current = true;
      postResult(window.opener, hostOrigin, buildResult({ status, nonce, chestRef, ...extra }), dev);
      setDone(status);
      window.setTimeout(() => window.close(), CLOSE_AFTER_MS);
    },
    [hostOrigin, nonce, chestRef, dev],
  );

  // A ref that does not resolve is reported to the host instead of leaving the popup hanging. A network mismatch is
  // NOT reported: the player decides on the switch screen, and the host hears only a real result.
  useEffect(() => {
    if (messaging && chestId === null) send("error", { error: "Unknown chest" });
  }, [messaging, chestId, send]);

  if (messaging === null) return <main className="min-h-[50vh]" aria-busy="true" />;

  if (chestId === null) {
    return (
      <main className="mx-auto max-w-[480px] px-6 py-16 text-center">
        <p className="text-[var(--dim)]">This chest does not exist.</p>
        {messaging && <p className="mt-3 text-sm text-[var(--dim)]">You can close this window.</p>}
      </main>
    );
  }

  if (switchPrompt && !done) {
    return (
      <main className="mx-auto max-w-[480px] px-6 py-16 text-center" role="alert">
        <p className="text-lg font-semibold">{switchPrompt.title}</p>
        <p className="mt-3 text-sm text-[var(--dim)]">{switchPrompt.body}</p>
        <button
          type="button"
          className="btn-landing btn-landing-p mt-6"
          onClick={() => switchNetwork(switchPrompt.target)}
        >
          {switchPrompt.button}
        </button>
        {messaging && (
          <p className="mt-4">
            <button
              type="button"
              className="text-sm text-[var(--dim)] underline underline-offset-4 hover:text-[var(--text)]"
              onClick={() => send("cancelled")}
            >
              Cancel
            </button>
          </p>
        )}
      </main>
    );
  }

  if (done) {
    const ok = done === "claimed";
    return (
      <main className="mx-auto max-w-[480px] px-6 py-16 text-center" role="status">
        <p className={ok ? "text-[var(--ok)] text-lg font-semibold" : "text-[var(--dim)]"}>
          {ok ? "Claimed" : done === "cancelled" ? "Cancelled" : "Something went wrong"}
        </p>
        <p className="mt-3 text-sm text-[var(--dim)]">You can close this window.</p>
      </main>
    );
  }

  return (
    <>
      {messaging && (
        <div className="flex justify-end border-b border-[var(--line)] px-4 py-2">
          <button
            type="button"
            className="text-sm text-[var(--dim)] underline underline-offset-4 hover:text-[var(--text)]"
            onClick={() => send("cancelled")}
          >
            Cancel
          </button>
        </div>
      )}
      <ChestSolve
        chestId={chestId}
        lockSalt
        onClaimed={messaging ? ({ hash }) => send("claimed", { txHash: hash }) : undefined}
      />
    </>
  );
}
