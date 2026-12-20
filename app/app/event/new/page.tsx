import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { cfg } from "@/lib/cfg";
import { eventModeEnabled } from "@/lib/event-mode";
import { OrganizerGate } from "./organizer-gate";

export const metadata: Metadata = { title: "Organizer sign-in", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic"; // the network comes from the request cookie

/** Event mode is testnet only: on mainnet this page does not exist. */
export default async function EventNewPage() {
  if (!eventModeEnabled(await cfg())) notFound();
  return (
    <main>
      <PageHeader eyebrow="Event mode · Testnet" title="Organizer sign-in" />
      <div className="mx-auto max-w-[640px] px-6 py-14">
        <OrganizerGate />
      </div>
    </main>
  );
}
