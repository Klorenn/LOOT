"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { EventApiError, chestLink, eventSheet, type PublicEvent } from "@/lib/event-client";

/**
 * One card per chest: number, question, prize and the QR that carries the chest link with its salt. Print styles
 * show only the sheet, black on white, two cards per row, never split across pages.
 */
export function QrSheet({ code }: { code: string }) {
  const [ev, setEv] = useState<PublicEvent | null>(null);
  const [error, setError] = useState<{ message: string; signIn: boolean } | null>(null);

  useEffect(() => {
    eventSheet(code)
      .then(setEv)
      .catch((e) =>
        setError(
          e instanceof EventApiError && e.status === 401
            ? { message: "Sign in as the organizer of this event to see its QR sheet.", signIn: true }
            : e instanceof EventApiError && e.status === 404
              ? { message: "This event does not exist, or it belongs to another organizer.", signIn: false }
              : { message: "The QR sheet could not be loaded. Try again.", signIn: false },
        ),
      );
  }, [code]);

  if (error) {
    return (
      <div className="mx-auto max-w-[640px] space-y-4 px-6 py-16">
        <p role="alert" className="text-[16px]">
          {error.message}
        </p>
        {error.signIn ? (
          <Link href="/event/new" className="btn-landing btn-landing-p">
            Organizer sign-in
          </Link>
        ) : null}
      </div>
    );
  }
  if (!ev) return <p className="mx-auto max-w-[640px] px-6 py-16 font-mono text-[13px] text-[var(--dim)]">Loading the QR sheet…</p>;

  const origin = window.location.origin; // `ev` only exists in the browser, after the fetch
  const ready = ev.chests.filter((c) => c.chestCode && c.salt);
  const missing = ev.chests.length - ready.length;
  return (
    <div className="qr-sheet mx-auto max-w-[900px] px-6 py-10">
      <style>{`
        @media print {
          @page { margin: 12mm; }
          body * { visibility: hidden !important; }
          .qr-sheet, .qr-sheet * { visibility: visible !important; }
          .qr-sheet { position: absolute; inset: 0 auto auto 0; width: 100%; max-width: none; padding: 0; background: #fff; color: #000; }
          .qr-sheet .no-print { display: none !important; }
          .qr-card { break-inside: avoid; border-color: #999 !important; background: #fff !important; color: #000 !important; }
          .qr-card * { color: #000 !important; }
        }
      `}</style>
      <div className="no-print mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="font-mono text-[12px] tracking-[0.08em] text-[var(--dim)] uppercase">QR sheet · Testnet</p>
          <h1 className="text-[26px] font-semibold">{ev.title}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => window.print()} className="btn-landing btn-landing-p">
            Print
          </button>
          <Link href={`/event/${ev.code}`} className="btn-landing btn-landing-s">
            Event page
          </Link>
        </div>
      </div>
      <p className="no-print mb-6 text-[14px] leading-[1.55] text-[var(--muted)]">
        Each code opens one chest. Keep this sheet private until the event: the codes are what lets people try an answer.
        {missing > 0 ? ` ${missing} ${missing === 1 ? "chest is" : "chests are"} not created yet and not shown.` : ""}
      </p>
      {missing > 0 ? (
        <p className="no-print mb-6">
          <Link href="/event/new" className="text-[var(--proof)] underline underline-offset-2">
            Finish creating the event
          </Link>
        </p>
      ) : null}
      <ol className="grid gap-5 sm:grid-cols-2 print:grid-cols-2">
        {ready.map((c) => {
          const link = chestLink(origin, c.chestCode!, c.salt!);
          return (
            <li key={c.index} className="qr-card flex flex-col items-center gap-4 rounded-[14px] border border-[var(--line)] bg-[var(--s1)] p-6 text-center">
              <p className="font-mono text-[12px] tracking-[0.08em] text-[var(--dim)] uppercase">
                {ev.title} · Chest {String(c.index + 1).padStart(2, "0")}
              </p>
              <div className="rounded-[10px] bg-white p-3">
                <QRCodeSVG value={link} size={200} level="M" marginSize={0} fgColor="#000000" bgColor="#ffffff" />
              </div>
              <p className="text-[17px] leading-[1.35] font-semibold break-words">{c.question}</p>
              <p className="font-mono text-[13px] text-[var(--muted)]">
                {c.prizeXlm} test XLM · {c.places} {c.places === 1 ? "place" : "places"}
              </p>
              <p className="text-[12px] text-[var(--dim)]">Scan with your phone camera. No app needed.</p>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
