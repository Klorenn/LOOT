import Link from "next/link";
import { LogoChest } from "@/components/logo-chest";

type Tone = "red" | "proof" | "gold" | "dim";

export function StateBlock({
  tone,
  label,
  title,
  body,
  chest = "closed",
  actions,
}: {
  tone: Tone;
  label: string;
  title: React.ReactNode;
  body: string;
  chest?: "closed" | "open" | "none";
  actions: { href: string; label: string; primary?: boolean }[];
}) {
  const color =
    tone === "red"
      ? "var(--red)"
      : tone === "proof"
        ? "var(--proof)"
        : tone === "gold"
          ? "var(--gold)"
          : "var(--dim)";

  return (
    <div className="flex flex-col items-start gap-8 sm:flex-row sm:items-center">
      {chest !== "none" && (
        <LogoChest
          className="w-[160px] shrink-0 sm:w-[200px]"
          deg={chest === "open" ? 28 : 0}
          showInside={chest === "open"}
        />
      )}
      <div>
        <p
          className="flex items-center gap-2 font-mono text-[12px] tracking-[0.08em] uppercase"
          style={{ color }}
        >
          <span
            className="size-[6px] rounded-full"
            style={{ background: color }}
            aria-hidden
          />
          {label}
        </p>
        <h2 className="mt-3 text-[clamp(28px,4vw,40px)] leading-[1.05] font-semibold tracking-[-0.03em]">
          {title}
        </h2>
        <p className="mt-3 max-w-[36rem] text-[16px] leading-[1.55] text-[var(--muted)]">
          {body}
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          {actions.map((a) => (
            <Link
              key={a.label}
              href={a.href}
              className={
                a.primary
                  ? "btn-landing btn-landing-p"
                  : "btn-landing btn-landing-s"
              }
            >
              {a.label}
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
