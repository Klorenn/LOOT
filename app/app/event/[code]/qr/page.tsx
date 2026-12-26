import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cfg } from "@/lib/cfg";
import { eventModeEnabled } from "@/lib/event-mode";
import { EVENT_CODE } from "@/lib/event-store";
import { QrSheet } from "./qr-sheet";

export const metadata: Metadata = { title: "QR sheet", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

/** Printable QR sheet of an event, for its organizer. The links are fetched in the browser with the organizer session. */
export default async function QrSheetPage({ params }: { params: Promise<{ code: string }> }) {
  if (!eventModeEnabled(await cfg())) notFound();
  const { code } = await params;
  if (!EVENT_CODE.test(code)) notFound();
  return (
    <main>
      <QrSheet code={code} />
    </main>
  );
}
