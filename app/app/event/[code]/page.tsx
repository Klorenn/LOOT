import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { cfg } from "@/lib/cfg";
import { eventModeEnabled } from "@/lib/event-mode";
import { eventKv } from "@/lib/event-kv";
import { eventStore } from "@/lib/event-store";
import { publicEventView } from "@/lib/event-server";

export const metadata: Metadata = { title: "Event", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic"; // the network comes from the request cookie

async function load(code: string) {
  try {
    const store = eventStore(eventKv());
    const e = await store.getEvent(code);
    return e ? publicEventView(e, await store.getChests(e.code, e.chests.length)) : null;
  } catch {
    return null;
  }
}

/** What an attendee sees for an event: its chests and how to open them. Testnet only. */
export default async function EventPage({ params }: { params: Promise<{ code: string }> }) {
  if (!eventModeEnabled(await cfg())) notFound();
  const { code } = await params;
  const ev = await load(code);
  if (!ev) notFound();
  const closes = new Date(ev.deadline * 1000);
  return (
    <main>
      <PageHeader eyebrow="Event · Testnet" title={ev.title} />
      <div className="mx-auto max-w-[760px] space-y-6 px-6 py-12">
        <p className="text-[15px] leading-[1.55] text-[var(--muted)]">
          {ev.chests.length} chests · {ev.totalXlm} test XLM in prizes · closes{" "}
          <time dateTime={closes.toISOString()}>{closes.toISOString().slice(0, 16).replace("T", " ")} UTC</time>
        </p>
        <div className="rounded-[14px] border border-[var(--line)] bg-[var(--s1)] p-5 text-[14px] leading-[1.6] text-[var(--muted)]">
          <p className="mb-1 font-semibold text-[var(--text)]">How to play</p>
          Find a chest’s QR code at the venue and scan it with your phone camera. Answer its question, sign in with a passkey (no app, no seed phrase)
          and the prize goes to your wallet. Each QR opens one chest.
        </div>
        <ol className="divide-y divide-[var(--line)] rounded-[14px] border border-[var(--line)] bg-[var(--s1)]">
          {ev.chests.map((c) => (
            <li key={c.index} className="flex items-center justify-between gap-4 px-4 py-3.5 text-[15px]">
              <span className="min-w-0">
                <span className="font-mono text-[12px] text-[var(--dim)]">{String(c.index + 1).padStart(2, "0")} </span>
                {c.chestCode ? (
                  <Link href={`/chest/${c.chestCode}`} className="break-words underline-offset-2 hover:underline">
                    {c.question}
                  </Link>
                ) : (
                  <span className="break-words text-[var(--dim)]">{c.question}</span>
                )}
              </span>
              <span className="shrink-0 text-right font-mono text-[12px] text-[var(--muted)]">
                {c.prizeXlm} XLM · {c.places} {c.places === 1 ? "place" : "places"}
                {c.chestCode ? null : <span className="block text-[var(--gold)]">not open yet</span>}
              </span>
            </li>
          ))}
        </ol>
        <p className="text-[13px] text-[var(--dim)]">Test network: the XLM here has no real value.</p>
      </div>
    </main>
  );
}
