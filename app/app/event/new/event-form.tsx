"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Input } from "@/components/ui/input";
import { EVENT_LIMITS } from "@/lib/event-caps";
import { parseEventCsv, stroopsToXlm } from "@/lib/event-plan";
import {
  CSV_TEMPLATE,
  buildEventBody,
  createChestRequest,
  createEventRequest,
  emptyRow,
  formErrors,
  myEvents,
  planTotals,
  type EventRow,
  type PublicEvent,
} from "@/lib/event-client";

const pad = (n: number) => String(n).padStart(2, "0");
/** datetime-local value, local time, tomorrow at the same hour */
function defaultCloses(): string {
  const d = new Date(Date.now() + 24 * 3600_000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
}

type Step = { label: string; state: "todo" | "doing" | "done" | "failed" };

function Field({ label, error, children, className = "" }: { label: string; error?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block space-y-1.5 ${className}`}>
      <span className="font-mono text-[12px] tracking-[0.06em] text-[var(--dim)] uppercase">{label}</span>
      {children}
      {error ? (
        <span role="alert" className="block text-[12px] leading-[1.45] text-[var(--red)]">
          {error}
        </span>
      ) : null}
    </label>
  );
}

/** Create an event: a form (or a CSV) of up to 20 chests, then one on-chain chest per row. Testnet only. */
export function EventForm() {
  const [title, setTitle] = useState("");
  const [closes, setCloses] = useState(defaultCloses);
  const [rows, setRows] = useState<EventRow[]>([emptyRow()]);
  const [showErrors, setShowErrors] = useState(false);
  const [csvErrors, setCsvErrors] = useState<string[]>([]);
  const [csvText, setCsvText] = useState("");
  const [csvOpen, setCsvOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [code, setCode] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [open, setOpen] = useState<PublicEvent[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    myEvents().then(setOpen).catch(() => setOpen([]));
  }, []);

  const [now, setNow] = useState(() => Date.now()); // refreshed on submit, so the deadline is checked against the real time
  const errors = useMemo(() => formErrors({ title, closes, rows }, now), [title, closes, rows, now]);
  const totals = planTotals(rows);
  const shown = showErrors ? errors : {};
  const setRow = (i: number, patch: Partial<EventRow>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  function importCsv(text: string) {
    const r = parseEventCsv(text);
    if (!r.ok) {
      setCsvErrors(r.errors);
      return;
    }
    setCsvErrors([]);
    setCsvOpen(false);
    setCsvText("");
    setRows(r.chests.map((c) => ({ question: c.question, answer: c.answer, prize: c.prize, places: String(c.places), hint: c.hint ?? "" })));
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > 200_000) return setCsvErrors(["The file is too large for an event of 20 chests."]);
    importCsv(await f.text());
  }

  function downloadTemplate() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([CSV_TEMPLATE + "\n"], { type: "text/csv" }));
    a.download = "loot-event-template.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /** Creates the chests of `eventCode` that do not exist yet, one at a time (also used to resume). */
  async function createChests(eventCode: string, labels: string[], from: Step[]) {
    let cur = from;
    const mark = (i: number, state: Step["state"]) => {
      cur = cur.map((s, j) => (j === i ? { ...s, state } : s));
      setSteps(cur);
    };
    for (let i = 0; i < labels.length; i++) {
      if (cur[i].state === "done") continue;
      mark(i, "doing");
      setPhase(`Creating chest ${i + 1} of ${labels.length} on Stellar…`);
      try {
        await createChestRequest(eventCode, i);
        mark(i, "done");
      } catch (e) {
        mark(i, "failed");
        throw e;
      }
    }
    setDone(true);
  }

  async function submit() {
    setShowErrors(true);
    setError(null);
    const at = Date.now();
    setNow(at);
    if (!code && Object.keys(formErrors({ title, closes, rows }, at)).length > 0) return;
    setBusy(true);
    try {
      let eventCode = code;
      const labels = rows.map((r) => r.question.trim());
      let from = steps.length === labels.length ? steps : labels.map((label): Step => ({ label, state: "todo" }));
      if (!eventCode) {
        setPhase("Hashing the answers on this device…");
        const body = await buildEventBody({ title, closes, rows }, (n, of) => setPhase(`Hashing the answers on this device… ${n}/${of}`));
        setPhase("Funding the event account…");
        eventCode = (await createEventRequest(body)).code;
        setCode(eventCode);
        from = labels.map((label): Step => ({ label, state: "todo" }));
        setSteps(from);
      }
      await createChests(eventCode, labels, from);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
      setPhase("");
    }
  }

  async function resume(ev: PublicEvent) {
    setError(null);
    setBusy(true);
    setCode(ev.code);
    const labels = ev.chests.map((c) => c.question);
    const from = ev.chests.map((c): Step => ({ label: c.question, state: c.chestCode ? "done" : "todo" }));
    setSteps(from);
    try {
      await createChests(ev.code, labels, from);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
      setPhase("");
    }
  }

  // ---------- progress / result ----------
  if (code) {
    return (
      <div className="space-y-6">
        <p className="text-[18px] font-semibold">{done ? "Your event is ready" : "Creating your event"}</p>
        <ol className="divide-y divide-[var(--line)] rounded-[14px] border border-[var(--line)] bg-[var(--s1)]">
          {steps.map((s, i) => (
            <li key={i} className="flex items-center justify-between gap-4 px-4 py-3 text-[14px]">
              <span className="min-w-0">
                <span className="font-mono text-[12px] text-[var(--dim)]">{pad(i + 1)} </span>
                <span className="break-words">{s.label}</span>
              </span>
              <span className="shrink-0 font-mono text-[12px]">
                {s.state === "done" ? (
                  <span className="text-[var(--ok)]">on-chain</span>
                ) : s.state === "doing" ? (
                  <span className="text-[var(--proof)]">creating…</span>
                ) : s.state === "failed" ? (
                  <span className="text-[var(--red)]">not created</span>
                ) : (
                  <span className="text-[var(--dim)]">waiting</span>
                )}
              </span>
            </li>
          ))}
        </ol>
        {phase ? (
          <p role="status" className="font-mono text-[13px] text-[var(--proof)]">
            {phase}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-[14px] leading-[1.5] text-[var(--red)]">
            {error} The chests already created are safe; continuing never creates one twice.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-3">
          {done ? (
            <>
              <Link href={`/event/${code}/qr`} className="btn-landing btn-landing-p">
                Open the QR sheet
              </Link>
              <Link href={`/event/${code}`} className="btn-landing btn-landing-s">
                Event page
              </Link>
            </>
          ) : (
            <button type="button" disabled={busy} onClick={() => void submit()} className="btn-landing btn-landing-p disabled:opacity-40">
              {busy ? "Working…" : "Continue"}
            </button>
          )}
        </div>
      </div>
    );
  }

  // ---------- form ----------
  const inputCls = (bad?: string) => `h-11 rounded-[10px] ${bad ? "border-[var(--red)]" : ""}`;
  return (
    <div className="space-y-6">
      {open.length > 0 ? (
        <div className="space-y-3 rounded-[14px] border border-[var(--line)] bg-[var(--s1)] p-5">
          <p className="font-mono text-[12px] tracking-[0.06em] text-[var(--dim)] uppercase">
            Your open events ({open.length} of {EVENT_LIMITS.maxOpenEventsPerPasskey})
          </p>
          <ul className="space-y-3">
            {open.map((ev) => {
              const missing = ev.chests.filter((c) => !c.chestCode).length;
              return (
                <li key={ev.code} className="flex flex-wrap items-center justify-between gap-3 text-[14px]">
                  <span className="min-w-0 break-words">
                    {ev.title} <span className="text-[var(--dim)]">· {ev.chests.length} chests</span>
                  </span>
                  <span className="flex shrink-0 flex-wrap gap-2">
                    {missing > 0 ? (
                      <button type="button" disabled={busy} onClick={() => void resume(ev)} className="btn-landing btn-landing-s btn-landing-sm">
                        Finish creating ({missing} left)
                      </button>
                    ) : (
                      <Link href={`/event/${ev.code}/qr`} className="btn-landing btn-landing-s btn-landing-sm">
                        QR sheet
                      </Link>
                    )}
                    <Link href={`/event/${ev.code}`} className="btn-landing btn-landing-s btn-landing-sm">
                      Event page
                    </Link>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      <div className="space-y-5 rounded-[14px] border border-[var(--line)] bg-[var(--s1)] p-5">
        <Field label="Event title" error={shown.title}>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="e.g. Stellar meetup Santiago" className={inputCls(shown.title)} />
        </Field>
        <Field label="Closes" error={shown.closes}>
          <Input type="datetime-local" value={closes} onChange={(e) => setCloses(e.target.value)} className={`${inputCls(shown.closes)} font-mono`} />
        </Field>
      </div>

      <div className="space-y-3 rounded-[14px] border border-[var(--line)] bg-[var(--s1)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[15px] font-semibold">Import from a CSV</p>
          <div className="flex flex-wrap gap-2">
            <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={(e) => void onFile(e)} className="hidden" aria-label="CSV file" />
            <button type="button" onClick={() => fileRef.current?.click()} className="btn-landing btn-landing-s btn-landing-sm">
              Choose a file
            </button>
            <button type="button" onClick={() => setCsvOpen((v) => !v)} className="btn-landing btn-landing-s btn-landing-sm">
              Paste text
            </button>
            <button type="button" onClick={downloadTemplate} className="btn-landing btn-landing-s btn-landing-sm">
              Template
            </button>
          </div>
        </div>
        <p className="text-[13px] leading-[1.5] text-[var(--muted)]">
          Columns: question, answer, prize (XLM per place), places, hint (optional). It replaces the chests below. The file is read on this device; the
          answers are never uploaded.
        </p>
        {csvOpen ? (
          <div className="space-y-2">
            <textarea
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              rows={6}
              aria-label="CSV text"
              placeholder={CSV_TEMPLATE}
              className="w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3 py-2.5 font-mono text-[13px] outline-none"
            />
            <button type="button" onClick={() => importCsv(csvText)} className="btn-landing btn-landing-s btn-landing-sm">
              Import
            </button>
          </div>
        ) : null}
        {csvErrors.length > 0 ? (
          <ul role="alert" className="space-y-1 text-[13px] leading-[1.45] text-[var(--red)]">
            {csvErrors.slice(0, 12).map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        ) : null}
      </div>

      <ol className="space-y-4">
        {rows.map((r, i) => (
          <li key={i} className="space-y-4 rounded-[14px] border border-[var(--line)] bg-[var(--s1)] p-5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[12px] tracking-[0.08em] text-[var(--dim)] uppercase">Chest {pad(i + 1)}</span>
              {rows.length > 1 ? (
                <button
                  type="button"
                  onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                  className="font-mono text-[12px] text-[var(--dim)] underline underline-offset-2 hover:text-[var(--text)]"
                >
                  Remove
                </button>
              ) : null}
            </div>
            <Field label="Question" error={shown[`q${i}`]}>
              <Input value={r.question} onChange={(e) => setRow(i, { question: e.target.value })} maxLength={140} className={inputCls(shown[`q${i}`])} />
            </Field>
            <Field label="Answer (stays on this device)" error={shown[`a${i}`]}>
              <Input value={r.answer} onChange={(e) => setRow(i, { answer: e.target.value })} autoComplete="off" className={`${inputCls(shown[`a${i}`])} font-mono`} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Prize per place (XLM)" error={shown[`p${i}`]}>
                <Input value={r.prize} onChange={(e) => setRow(i, { prize: e.target.value })} inputMode="decimal" className={`${inputCls(shown[`p${i}`])} font-mono`} />
              </Field>
              <Field label="Places" error={shown[`n${i}`]}>
                <Input value={r.places} onChange={(e) => setRow(i, { places: e.target.value })} inputMode="numeric" className={`${inputCls(shown[`n${i}`])} font-mono`} />
              </Field>
            </div>
            <Field label="Hint (optional)">
              <Input value={r.hint} onChange={(e) => setRow(i, { hint: e.target.value })} maxLength={200} className={inputCls()} />
            </Field>
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          disabled={rows.length >= EVENT_LIMITS.maxChestsPerEvent}
          onClick={() => setRows((rs) => [...rs, emptyRow()])}
          className="btn-landing btn-landing-s disabled:opacity-40"
        >
          Add a chest
        </button>
        <p className="font-mono text-[13px] text-[var(--muted)]">
          {totals.chests} of {EVENT_LIMITS.maxChestsPerEvent} chests · {totals.totalStroops === null ? "…" : stroopsToXlm(totals.totalStroops)} of 200 test XLM
        </p>
      </div>
      {shown.total ? (
        <p role="alert" className="text-[14px] text-[var(--red)]">
          {shown.total}
        </p>
      ) : null}

      <div className="space-y-3">
        <button type="button" disabled={busy} onClick={() => void submit()} className="btn-landing btn-landing-p disabled:opacity-40">
          {busy ? phase || "Working…" : "Create the event"}
        </button>
        <p className="text-[13px] leading-[1.5] text-[var(--muted)]">
          Testnet only: prizes are test XLM with no value, funded from the LOOT test pool. Anyone who scans a chest’s QR and knows the answer can claim a
          place.
        </p>
        {showErrors && Object.keys(errors).length > 0 ? (
          <p role="alert" className="text-[14px] text-[var(--red)]">
            Fix the fields marked in red.
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-[14px] leading-[1.5] text-[var(--red)]">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
