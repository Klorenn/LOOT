"use client";

import Link from "next/link";
import { useNet } from "@/components/network-provider";
import { MAINNET_RECORD, MAINNET_V2_RECORD } from "@/lib/mainnet-record";

/** Franja roja si la config de mainnet está incompleta pero mainnet está activa (no puede operar). */
export function ConfigBanner() {
  const { CONFIG_INCOMPLETE, CONFIG_ISSUES, IS_MAINNET } = useNet();
  if (!IS_MAINNET || !CONFIG_INCOMPLETE) return null;
  return (
    <div
      role="alert"
      className="relative z-[300] w-full bg-[var(--red)] px-4 py-2 text-center font-mono text-[12px] font-medium text-white"
    >
      Mainnet configuration incomplete: missing or invalid {CONFIG_ISSUES.join(", ")}. Chest creation and claims are disabled.
    </div>
  );
}

/** Franja dorada permanente mientras mainnet esté activa: fondos reales. Lleva a /network. */
export function MainnetStrip() {
  const { IS_MAINNET } = useNet();
  if (!IS_MAINNET) return null;
  return (
    <Link
      href="/network"
      role="status"
      className="flex h-[var(--network-strip-h)] w-full items-center justify-center rounded-none bg-[var(--gold)] px-4 font-mono text-[12px] font-semibold tracking-[0.06em] text-[#14110a]"
    >
      MAINNET · REAL FUNDS
    </Link>
  );
}

export const TRANSCRIPT_URL = MAINNET_RECORD.ceremony.transcriptUrl;
export const TRANSCRIPT_V2_URL = MAINNET_V2_RECORD.ceremony.transcriptUrl;

/**
 * Honestidad sobre el trusted setup (solo mainnet). v1: 1 contribuyente + beacon del ledger de Stellar.
 * v2: ceremonia multiparte (4 contribuyentes + beacon). `version` = registry del cofre; por defecto, donde se crea.
 */
export function TrustedSetupNote({ className = "", version }: { className?: string; version?: 1 | 2 }) {
  const { IS_MAINNET, CREATE_VERSION } = useNet();
  if (!IS_MAINNET) return null;
  const v2 = (version ?? CREATE_VERSION) === 2;
  return (
    <p className={`text-[13px] leading-[1.5] text-[var(--dim)] ${className}`}>
      {v2
        ? `Trusted setup: multi-party ceremony, ${MAINNET_V2_RECORD.ceremony.contributors} contributors + a Stellar ledger beacon (not pre-announced).`
        : "Trusted setup: 1 contributor + a Stellar ledger beacon (not pre-announced)."}{" "}
      <a href={v2 ? TRANSCRIPT_V2_URL : TRANSCRIPT_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-[var(--text)]">
        See the transcript
      </a>
      .
    </p>
  );
}

export const TESTED_LINE = "Contracts tested · unit tests · testnet end-to-end · Kuyfi scan";

/** Aviso de mainnet: qué se probó (detalle y evidencia en /network). `compact` para el footer. Nunca dice "audited". */
export function BetaNotice({ compact = false }: { compact?: boolean }) {
  const { IS_MAINNET, CAPS, CREATE_VERSION } = useNet();
  if (!IS_MAINNET) return null;
  if (compact) {
    return (
      <p className="font-mono text-[12px] text-[var(--gold)]">
        <Link href="/network" className="underline underline-offset-2">
          {TESTED_LINE}
        </Link>
      </p>
    );
  }
  return (
    <div
      role="note"
      className="rounded-[10px] border border-[var(--line)] bg-[var(--s1)] p-4 text-[14px] leading-[1.55] text-[var(--muted)]"
      style={{ borderLeftWidth: 3, borderLeftColor: "var(--gold)" }}
    >
      <p className="font-medium text-[var(--text)]">
        <Link href="/network" className="underline underline-offset-2">
          {TESTED_LINE}
        </Link>
      </p>
      <p className="mt-1">
        Real funds on Stellar mainnet.{" "}
        {CREATE_VERSION === 2
          ? "Registry v2 is open: anyone can create a chest, and sponsored creation pauses while the open funds of the protocol are above a safety limit."
          : "Kuyfi black-box scan of the identical bytecode on testnet: 0 findings (registry + verifier)."}{" "}
        Limits:{" "}
        {Number.isFinite(CAPS.maxPrizePerPlaceXlm) ? `${CAPS.maxPrizePerPlaceXlm} XLM per claim` : "no per-claim cap"},{" "}
        {Number.isFinite(CAPS.maxTotalPrizeXlm) ? `${CAPS.maxTotalPrizeXlm} XLM per chest in total` : "no total cap"}.
      </p>
      <TrustedSetupNote className="mt-2" />
    </div>
  );
}
