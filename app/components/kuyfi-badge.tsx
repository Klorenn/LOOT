import { getKuyfiSummary } from "@/lib/kuyfi";

const WRAP =
  "inline-flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[var(--radius)] border border-[var(--line)] bg-[var(--s1)] px-3 py-2 font-mono text-[12px] tracking-[0.04em]";

function Dot({ color }: { color: string }) {
  return (
    <span
      className="inline-block size-[6px] rounded-full"
      style={{ background: color }}
      aria-hidden
    />
  );
}

/** Automated black-box scan result for a deployed contract. Not an audit. */
export async function KuyfiBadge({ contractId }: { contractId: string }) {
  const summary = await getKuyfiSummary(contractId);

  if (!summary) {
    return (
      <span className={WRAP} style={{ color: "var(--dim)" }}>
        <Dot color="var(--dim)" />
        Kuyfi scan · not run yet
      </span>
    );
  }

  const date = summary.scannedAt.slice(0, 10);
  const { counts } = summary;
  const clean =
    counts !== null &&
    counts.critical === 0 &&
    counts.high === 0 &&
    counts.medium === 0 &&
    counts.low === 0;

  if (clean) {
    return (
      <span
        className={WRAP}
        title="Kuyfi is an automated black-box scanner for Soroban contracts. Clean scan ≠ formal audit."
      >
        <Dot color="var(--ok)" />
        <span className="text-[var(--text)]">Kuyfi scan: no findings ✓</span>
        <time dateTime={summary.scannedAt} className="text-[var(--dim)]">
          {date}
        </time>
        <a
          href={summary.reportUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[var(--proof)] underline-offset-4 hover:underline"
        >
          Report ↗
        </a>
      </span>
    );
  }

  const parts: string[] = [];
  if (counts) {
    if (counts.critical) parts.push(`${counts.critical} critical`);
    if (counts.high) parts.push(`${counts.high} high`);
    if (counts.medium) parts.push(`${counts.medium} medium`);
    if (counts.low) parts.push(`${counts.low} low`);
  }

  return (
    <span
      className={WRAP}
      title="Kuyfi is an automated black-box scanner for Soroban contracts. Findings need manual review."
    >
      <Dot color={counts && counts.critical + counts.high > 0 ? "var(--red)" : "var(--gold)"} />
      <span className="text-[var(--text)]">
        Kuyfi scan{parts.length ? `: ${parts.join(", ")}` : ""}
      </span>
      <time dateTime={summary.scannedAt} className="text-[var(--dim)]">
        {date}
      </time>
      <a
        href={summary.reportUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="text-[var(--proof)] underline-offset-4 hover:underline"
      >
        Report ↗
      </a>
    </span>
  );
}
