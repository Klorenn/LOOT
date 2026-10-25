"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { Input } from "@/components/ui/input";
import { PageHeader, Em } from "@/components/app/page-header";
import { LogoChest } from "@/components/logo-chest";
import { ExampleTag } from "@/components/app/example-tag";
import { KV } from "@/components/app/kv";
import { TEMPLATES, type ChestTemplate } from "@/lib/templates";
import { fingerprintAnswer, normalizeAnswer, saltFromQuestion } from "loot";
import type { CreateQuote } from "loot";

function ord(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10 > 3 ? 0 : n % 10]}`;
}

/** XLM string with at most 7 decimals, no trailing zeros. */
function fmt(n: number): string {
  return n.toFixed(7).replace(/\.?0+$/, "");
}

const TIER_RE = /^\d+(\.\d{1,7})?$/;

const STEPS = [
  "Puzzle",
  "Answer hash",
  "Reward",
  "Expiry",
  "Review & fund",
] as const;

export default function CreateChestPage() {
  const [step, setStep] = useState(0);
  const [tpl, setTpl] = useState<ChestTemplate>(TEMPLATES[2]);
  const [question, setQuestion] = useState(TEMPLATES[2].question);
  const [hint, setHint] = useState(TEMPLATES[2].hint);
  const [answer, setAnswer] = useState(TEMPLATES[2].answer);
  const [hashHex, setHashHex] = useState<string | null>(null);
  const [hashOk, setHashOk] = useState(false);
  const [prize, setPrize] = useState(TEMPLATES[2].prize);
  // Prize per place, in claim order (1st, 2nd, ...). One contract code path: equal prizes
  // are just N equal rows.
  const [tiers, setTiers] = useState<string[]>(() =>
    Array(TEMPLATES[2].maxClaims).fill(String(TEMPLATES[2].prize)),
  );
  const tiersKey = tiers.join(",");
  const tiersValid =
    tiers.length >= 1 && tiers.length <= 50 && tiers.every((t) => TIER_RE.test(t) && Number(t) > 0);
  const total = tiers.reduce((a, t) => a + (Number(t) || 0), 0);
  const [difficulty, setDifficulty] = useState(2);
  const [durationDays, setDurationDays] = useState(7);
  const [quote, setQuote] = useState<CreateQuote | null>(null);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);
  const [maxClaims, setMaxClaims] = useState(TEMPLATES[2].maxClaims);
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    chestId: string;
    link: string;
    widget: string;
    explorer: string | null;
  } | null>(null);

  // Fee breakdown shown BEFORE signing/funding (review step).
  useEffect(() => {
    if (step !== STEPS.length - 1) return;
    let cancelled = false;
    setQuote(null);
    setQuoteErr(null);
    fetch(
      `/api/quote?prizes=${tiersKey}&days=${durationDays}`,
    )
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "quote failed");
        if (!cancelled) setQuote(d as CreateQuote);
      })
      .catch((e) => !cancelled && setQuoteErr(String(e.message || e)));
    return () => {
      cancelled = true;
    };
  }, [step, tiersKey, durationDays]);

  async function hashAnswer() {
    if (!normalizeAnswer(answer)) {
      setHashHex(null);
      setHashOk(false);
      return;
    }
    const { fingerprintHex } = await fingerprintAnswer(
      answer,
      saltFromQuestion(question),
    );
    setHashHex(fingerprintHex);
    setHashOk(true);
    setFieldErr((e) => ({ ...e, answer: "" }));
  }

  function pick(t: ChestTemplate) {
    setTpl(t);
    setQuestion(t.question);
    setHint(t.hint);
    setAnswer(t.answer);
    setPrize(t.prize);
    setMaxClaims(t.maxClaims);
    setTiers(Array(t.maxClaims).fill(String(t.prize)));
    setHashHex(null);
    setHashOk(false);
    setResult(null);
  }

  function validateStep(): boolean {
    const e: Record<string, string> = {};
    if (step === 0 && !question.trim()) e.question = "Puzzle text is required.";
    if (step === 1 && !hashOk) e.answer = "Enter an answer and blur to hash locally.";
    if (step === 2 && !tiersValid)
      e.prize = "1 to 50 places; every prize must be > 0 with at most 7 decimals.";
    if (step === 3 && !(durationDays >= 1 && durationDays <= 30))
      e.expires = "Duration must be 1 to 30 days.";
    setFieldErr(e);
    return Object.keys(e).length === 0;
  }

  function next() {
    if (!validateStep()) return;
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
  }

  function back() {
    setStep((s) => Math.max(0, s - 1));
  }

  async function onFund() {
    if (!validateStep()) return;
    setBusy(true);
    setError(null);
    try {
      // salt is derived from the on-chain question (see SDK saltFromQuestion)
      const { fingerprintHex } = await fingerprintAnswer(
        answer,
        saltFromQuestion(question),
      );

      let adminKey = sessionStorage.getItem("chestzk.adminKey") || "";
      if (!adminKey) {
        adminKey = window.prompt("Admin key") || "";
        if (adminKey) sessionStorage.setItem("chestzk.adminKey", adminKey);
      }
      const res = await fetch("/api/create-chest", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-key": adminKey,
        },
        body: JSON.stringify({
          question,
          fingerprintHex,
          prizesXlm: tiers,
          durationDays,
          meta: {
            template: tpl.id,
            question,
            hint,
            difficulty,
          },
        }),
      });
      const data = await res.json();
      if (res.status === 403) {
        sessionStorage.removeItem("chestzk.adminKey");
        throw new Error("Invalid admin key (403)");
      }
      if (!res.ok) throw new Error(data.error || "Could not create");
      setResult({
        chestId: data.chestAddress,
        link: data.link,
        widget: data.widget,
        explorer: data.explorer,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  // The salt is public (derived from the question): the answer is the only secret.
  const weakAnswer = useMemo(() => {
    const n = normalizeAnswer(answer);
    if (!n) return false;
    const common = ["password", "secret", "stellar", "bitcoin", "ethereum", "hello", "chestzk"];
    return n.length < 12 || /^\d+$/.test(n) || common.includes(n);
  }, [answer]);
  const diffLabel = ["Easy", "Medium", "Hard", "Brutal"][difficulty - 1] || "Hard";
  const previewHash = useMemo(
    () => (hashHex ? `${hashHex.slice(0, 10)}…` : "—"),
    [hashHex],
  );

  if (result) {
    return (
      <main>
        <PageHeader
          tint="ok"
          eyebrow="Chest created · testnet"
          title={
            <>
              Chest #{result.chestId} is <Em tone="ok">live.</Em>
            </>
          }
          lead="Share the link. Solvers prove in-browser; only the hash sits on-chain."
        />
        <div className="mx-auto flex max-w-[480px] flex-col items-center gap-6 px-6 py-12">
          <div className="rounded-[14px] bg-white p-3">
            <QRCodeSVG value={result.link} size={160} />
          </div>
          <a
            href={result.link}
            className="break-all text-center text-sm text-[var(--proof)] underline"
          >
            {result.link}
          </a>
          <div className="flex flex-wrap gap-3">
            <Link href={`/chest/${result.chestId}`} className="btn-landing btn-landing-p">
              Open chest →
            </Link>
            <Link href="/dashboard" className="btn-landing btn-landing-s">
              Dashboard
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main>
      <PageHeader
        eyebrow={`New chest · step ${step + 1} of ${STEPS.length}`}
        title={
          <>
            Create a <Em>chest</Em>
          </>
        }
        lead="Escrow a prize behind a riddle. Only the hash of the answer goes on-chain."
      />

      <div className="mx-auto grid max-w-[1200px] gap-12 px-6 py-10 lg:grid-cols-[220px_1fr_340px]">
        {/* Stepper */}
        <nav aria-label="Create steps" className="space-y-1">
          {STEPS.map((label, i) => {
            const done = i < step;
            const current = i === step;
            return (
              <button
                key={label}
                type="button"
                onClick={() => i <= step && setStep(i)}
                className="flex w-full items-center gap-3 py-2.5 text-left font-mono text-[13px]"
              >
                <span
                  className={
                    done
                      ? "text-[var(--ok)]"
                      : current
                        ? "text-[var(--proof)]"
                        : "text-[var(--dim)]"
                  }
                >
                  {done ? "✓" : current ? "●" : "○"}{" "}
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span
                  className={
                    current ? "text-[var(--text)]" : "text-[var(--muted)]"
                  }
                >
                  {label}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Form */}
        <div className="min-w-0">
          <div className="rounded-[14px] border border-[var(--line)] bg-[var(--s1)]">
            <header className="flex items-center justify-between border-b border-[var(--line)] px-5 py-3.5">
              <span className="font-mono text-[12px] tracking-[0.08em] text-[var(--dim)] uppercase">
                {String(step + 1).padStart(2, "0")} · {STEPS[step]}
              </span>
            </header>
            <div className="space-y-5 p-5">
              {step === 0 && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    {TEMPLATES.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => pick(t)}
                        className={`rounded-[10px] border p-3 text-left text-sm ${
                          tpl.id === t.id
                            ? "border-[var(--proof)] bg-[var(--s2)]"
                            : "border-[var(--line)] hover:border-[var(--line2)]"
                        }`}
                      >
                        <p className="font-medium">{t.name}</p>
                        <p className="mt-1 text-[12px] text-[var(--dim)]">
                          {t.blurb}
                        </p>
                      </button>
                    ))}
                  </div>
                  <Field
                    label="Puzzle"
                    hint="Public on-chain metadata"
                    error={fieldErr.question}
                  >
                    <textarea
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      rows={4}
                      className={`w-full rounded-[10px] border bg-[var(--bg)] px-3 py-2.5 text-[15px] outline-none ${
                        fieldErr.question
                          ? "border-[var(--red)]"
                          : "border-[var(--line)]"
                      }`}
                    />
                  </Field>
                  <Field label="Hint (optional)">
                    <Input
                      value={hint}
                      onChange={(e) => setHint(e.target.value)}
                      className="h-11 rounded-[10px]"
                    />
                  </Field>
                </>
              )}

              {step === 1 && (
                <Field
                  label="Answer"
                  hint="Normalized to lowercase, no spaces. Never sent to any server."
                  error={fieldErr.answer}
                  ok={
                    hashOk && hashHex
                      ? `✓ Hashed locally: ${hashHex.slice(0, 18)}… Only the hash is stored.`
                      : undefined
                  }
                >
                  <Input
                    type="password"
                    value={answer}
                    onChange={(e) => {
                      setAnswer(e.target.value);
                      setHashOk(false);
                    }}
                    onBlur={() => void hashAnswer()}
                    className={`h-11 rounded-[10px] font-mono ${
                      hashOk
                        ? "border-[var(--ok)]"
                        : fieldErr.answer
                          ? "border-[var(--red)]"
                          : ""
                    }`}
                  />
                  {weakAnswer && (
                    <span className="font-mono text-[12px] text-[var(--gold)]" role="note">
                      Weak answer: the fingerprint is public, so a short, numeric or
                      common answer can be brute-forced and the prize taken. Use a long,
                      unguessable phrase.
                    </span>
                  )}
                </Field>
              )}

              {step === 2 && (
                <>
                  <Field
                    label="Prize per place (XLM)"
                    hint="Places are claim order: the first valid proof wins 1st. Escrowed in the contract; fees never touch it."
                    error={fieldErr.prize}
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="btn-landing btn-landing-s"
                          onClick={() => {
                            const n = tiers.length || 1;
                            setTiers(Array(n).fill(fmt(total / n)));
                          }}
                        >
                          Equal
                        </button>
                        <button
                          type="button"
                          className="btn-landing btn-landing-s"
                          onClick={() =>
                            setTiers([0.5, 0.3, 0.2].map((f) => fmt(total * f)))
                          }
                        >
                          Podium 50-30-20%
                        </button>
                      </div>
                      {tiers.map((t, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <span className="w-12 font-mono text-[12px] text-[var(--dim)]">
                            {ord(i + 1)}
                          </span>
                          <Input
                            type="text"
                            inputMode="decimal"
                            value={t}
                            aria-label={`${ord(i + 1)} place prize`}
                            onChange={(e) =>
                              setTiers((cur) =>
                                cur.map((x, j) => (j === i ? e.target.value : x)),
                              )
                            }
                            className="h-11 rounded-[10px] font-mono"
                          />
                          <button
                            type="button"
                            aria-label={`Remove ${ord(i + 1)} place`}
                            disabled={tiers.length <= 1}
                            className="btn-landing btn-landing-s disabled:opacity-40"
                            onClick={() =>
                              setTiers((cur) => cur.filter((_, j) => j !== i))
                            }
                          >
                            ×
                          </button>
                        </div>
                      ))}
                      <div className="flex items-center justify-between">
                        <button
                          type="button"
                          disabled={tiers.length >= 50}
                          className="btn-landing btn-landing-s disabled:opacity-40"
                          onClick={() =>
                            setTiers((cur) => [...cur, cur[cur.length - 1] || "1"])
                          }
                        >
                          + Add place
                        </button>
                        <span className="font-mono text-[12px] text-[var(--gold)]">
                          Total {fmt(total)} XLM
                        </span>
                      </div>
                      <p className="font-mono text-[11px] leading-[1.5] text-[var(--dim)]">
                        Heads up: nothing stops one person who knows the answer from taking
                        several places.
                      </p>
                    </div>
                  </Field>
                  <div>
                    <p className="mb-2 font-mono text-[12px] tracking-[0.06em] text-[var(--dim)] uppercase">
                      Difficulty
                    </p>
                    <div className="inline-flex overflow-hidden rounded-[10px] border border-[var(--line)]">
                      {(["Easy", "Medium", "Hard", "Brutal"] as const).map(
                        (d, i) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => setDifficulty(i + 1)}
                            className={`px-3 py-2 font-mono text-[12px] ${
                              difficulty === i + 1
                                ? "bg-[var(--s2)] text-[var(--text)]"
                                : "text-[var(--muted)]"
                            } ${i ? "border-l border-[var(--line)]" : ""}`}
                          >
                            {d}
                          </button>
                        ),
                      )}
                    </div>
                  </div>
                </>
              )}

              {step === 3 && (
                <>
                  <Field
                    label="Duration (days)"
                    hint="1 to 30. After that nobody can claim; unclaimed prize and unused fee reserve return to you on close."
                    error={fieldErr.expires}
                  >
                    <Input
                      type="number"
                      min={1}
                      max={30}
                      value={durationDays}
                      onChange={(e) => setDurationDays(Number(e.target.value))}
                      className="h-11 rounded-[10px] font-mono"
                    />
                  </Field>
                </>
              )}

              {step === 4 && (
                <div className="space-y-3 font-mono text-[13px]">
                  <p>
                    <span className="text-[var(--dim)]">Puzzle · </span>
                    {question.slice(0, 80)}
                    {question.length > 80 ? "…" : ""}
                  </p>
                  <p>
                    <span className="text-[var(--dim)]">Hash · </span>
                    {previewHash}
                  </p>
                  <p>
                    <span className="text-[var(--dim)]">Prizes · </span>
                    <span className="text-[var(--gold)]">
                      {tiers.map((t, i) => `${ord(i + 1)} ${t}`).join(" · ")}
                    </span>
                  </p>
                  <p>
                    <span className="text-[var(--dim)]">Difficulty · </span>
                    {diffLabel}
                  </p>
                  <p>
                    <span className="text-[var(--dim)]">Duration · </span>
                    {durationDays} days
                  </p>
                  <p>
                    <span className="text-[var(--dim)]">Places · </span>
                    {tiers.length}
                  </p>
                  <div className="mt-2 space-y-1 rounded-[10px] border border-[var(--line)] p-3">
                    <p className="text-[var(--dim)] uppercase">
                      Breakdown (XLM)
                    </p>
                    {quote ? (
                      <>
                        {quote.places.map((pl) => (
                          <p key={pl.place}>
                            {ord(pl.place)} place · {pl.amountXlm}
                          </p>
                        ))}
                        <p>Prize total · {quote.prizeXlm}</p>
                        <p>Creation fee (non-refundable) · {quote.creationFeeXlm}</p>
                        <p>
                          Fee reserve ({quote.dailyFeeBps / 100}%/day x{" "}
                          {quote.durationDays} days, unused part refunded) ·{" "}
                          {quote.feeReserveXlm}
                        </p>
                        <p>
                          Network / deploy cost
                          {quote.networkEstimateFromSimulation
                            ? " (simulated)"
                            : " (estimate)"}{" "}
                          · {quote.networkEstimateXlm}
                        </p>
                        <p className="text-[var(--gold)]">
                          Total · {quote.totalXlm}
                        </p>
                      </>
                    ) : quoteErr ? (
                      <p className="text-[var(--red)]">{quoteErr}</p>
                    ) : (
                      <p className="text-[var(--dim)]">Calculating…</p>
                    )}
                  </div>
                </div>
              )}

              {error && (
                <p className="text-sm text-[var(--red)]" role="alert">
                  {error}
                </p>
              )}
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={back}
              disabled={step === 0}
              className="btn-landing btn-landing-s disabled:opacity-40"
            >
              ← Back
            </button>
            <button type="button" className="btn-landing btn-landing-s">
              Save draft
            </button>
            {step < STEPS.length - 1 ? (
              <button
                type="button"
                onClick={next}
                className="btn-landing btn-landing-p"
              >
                Continue to {STEPS[step + 1]} →
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void onFund()}
                disabled={busy}
                className="btn-landing btn-landing-p"
              >
                {busy ? "Funding…" : "Fund & create chest"}
              </button>
            )}
          </div>
        </div>

        {/* Live preview */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="rounded-[14px] border border-[var(--line)] bg-[var(--s1)] p-5">
            <div className="flex items-start justify-between gap-3">
              <LogoChest className="w-[100px]" />
              <ExampleTag>preview</ExampleTag>
            </div>
            <h2 className="mt-4 text-[20px] font-semibold tracking-[-0.02em]">
              {tpl.name}
            </h2>
            <p className="mt-1 font-mono text-[12px] text-[var(--dim)]">
              #draft · {diffLabel}
            </p>
            <div className="mt-4">
              <KV
                rows={[
                  {
                    label: "Prize total",
                    value: (
                      <span className="text-[var(--gold)]">{fmt(total)} XLM</span>
                    ),
                  },
                  { label: "Hash", value: previewHash },
                  {
                    label: "Expires",
                    value: `${durationDays} days`,
                  },
                ]}
              />
            </div>
            <p className="mt-4 font-mono text-[11px] leading-[1.5] text-[var(--dim)]">
              Deploy cost covered by relayer on testnet.
            </p>
          </div>
        </aside>
      </div>
    </main>
  );
}

function Field({
  label,
  hint,
  error,
  ok,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  ok?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-2">
      <span className="font-mono text-[12px] tracking-[0.06em] text-[var(--dim)] uppercase">
        {label}
      </span>
      {children}
      {ok && (
        <span className="font-mono text-[12px] text-[var(--ok)]">{ok}</span>
      )}
      {error && (
        <span className="font-mono text-[12px] text-[var(--red)]">{error}</span>
      )}
      {hint && !error && !ok && (
        <span className="font-mono text-[12px] text-[var(--dim)]">{hint}</span>
      )}
    </label>
  );
}
