import { EVENT_LIMITS, validateEventPlan, xlmToStroops, type LimitCode } from "./event-limits";

/**
 * Shape and rules of an event as the organizer submits it (testnet only). Pure: shared by the form, the CSV
 * import and the server route, so all three refuse the same things. Answers never appear here: the browser turns
 * each answer into a fingerprint (argon2id + Poseidon, lib/kdf.ts) and only that and the salt travel.
 */
const STROOPS = BigInt(10_000_000);

export const EVENT_RULES = {
  titleMax: 80,
  questionMax: 140,
  hintMax: 200,
  maxPlaces: 1000,
  /** registry v2 rejects a chest funded above 50 XLM in total (contract error #17) */
  maxChestStroops: BigInt(50) * STROOPS,
  minDeadlineSecs: 10 * 60,
  maxDeadlineSecs: 30 * 86400,
} as const;

export type EventChestInput = {
  question: string;
  hint?: string;
  /** 64 hex chars: Poseidon(argon2id(answer, salt), salt) */
  fingerprintHex: string;
  /** decimal field element; goes only into the QR link (`#s=`) and the sealed event record */
  salt: string;
  /** stroops per place */
  prizeStroops: bigint;
  places: number;
};
export type EventInput = { title: string; deadline: number; chests: EventChestInput[] };

export const stroopsToXlm = (s: bigint): string => {
  const frac = (s % STROOPS).toString().padStart(7, "0").replace(/0+$/, "");
  return `${s / STROOPS}${frac ? `.${frac}` : ""}`;
};

const text = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length > 0 && t.length <= max ? t : null;
};

export type ParseFail = { ok: false; error: string; code: LimitCode | "bad_request" };

/** Validates the JSON body of POST /api/event. `nowSec` is injected (no clock here). */
export function parseEventInput(body: unknown, nowSec: number): { ok: true; input: EventInput; totalStroops: bigint } | ParseFail {
  const bad = (error: string): ParseFail => ({ ok: false, error, code: "bad_request" });
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== "object") return bad("bad request");
  const title = text(b.title, EVENT_RULES.titleMax);
  if (!title) return bad(`the event needs a title of at most ${EVENT_RULES.titleMax} characters`);
  const deadline = b.deadline;
  if (!Number.isSafeInteger(deadline)) return bad("bad deadline");
  if ((deadline as number) < nowSec + EVENT_RULES.minDeadlineSecs) return bad("the event must stay open for at least 10 minutes");
  if ((deadline as number) > nowSec + EVENT_RULES.maxDeadlineSecs) return bad("the event can stay open for at most 30 days");
  if (!Array.isArray(b.chests) || b.chests.length === 0) return bad("add at least one chest");
  if (b.chests.length > EVENT_LIMITS.maxChestsPerEvent) return { ok: false, error: `an event has at most ${EVENT_LIMITS.maxChestsPerEvent} chests`, code: "too_many_chests" };

  const chests: EventChestInput[] = [];
  const seen = new Set<string>();
  let total = BigInt(0);
  for (const [i, raw] of (b.chests as unknown[]).entries()) {
    const n = i + 1;
    const c = raw as Record<string, unknown> | null;
    if (!c || typeof c !== "object") return bad(`chest ${n}: bad request`);
    const question = text(c.question, EVENT_RULES.questionMax);
    if (!question) return bad(`chest ${n}: the question is required (at most ${EVENT_RULES.questionMax} characters)`);
    let hint: string | undefined;
    if (c.hint !== undefined && c.hint !== null && c.hint !== "") {
      const h = text(c.hint, EVENT_RULES.hintMax);
      if (!h) return bad(`chest ${n}: the hint is too long`);
      hint = h;
    }
    const fp = typeof c.fingerprintHex === "string" ? c.fingerprintHex.toLowerCase() : "";
    if (!/^[0-9a-f]{64}$/.test(fp)) return bad(`chest ${n}: bad fingerprint`);
    if (seen.has(fp)) return bad(`chest ${n}: duplicate fingerprint`);
    seen.add(fp);
    if (typeof c.salt !== "string" || !/^\d{1,80}$/.test(c.salt)) return bad(`chest ${n}: bad salt`);
    const prize = xlmToStroops(c.prize as string | number);
    if (prize === null || prize <= BigInt(0)) return bad(`chest ${n}: the prize must be a positive amount of XLM`);
    if (!Number.isSafeInteger(c.places) || (c.places as number) < 1 || (c.places as number) > EVENT_RULES.maxPlaces)
      return bad(`chest ${n}: places must be between 1 and ${EVENT_RULES.maxPlaces}`);
    const chestTotal = prize * BigInt(c.places as number);
    if (chestTotal > EVENT_RULES.maxChestStroops) return bad(`chest ${n}: a chest can hold at most 50 XLM in total (prize × places)`);
    total += chestTotal;
    chests.push({ question, ...(hint ? { hint } : {}), fingerprintHex: fp, salt: c.salt, prizeStroops: prize, places: c.places as number });
  }
  const plan = validateEventPlan({ chests: chests.length, totalXlm: stroopsToXlm(total) });
  if (!plan.ok)
    return {
      ok: false,
      code: plan.code,
      error: plan.code === "over_total_xlm" ? "an event can hold at most 200 XLM in total" : plan.code === "too_many_chests" ? "an event has at most 20 chests" : "bad event plan",
    };
  return { ok: true, input: { title, deadline: deadline as number, chests }, totalStroops: plan.totalStroops };
}

// ---------- CSV import (organizer's browser) ----------
export type CsvChest = { question: string; answer: string; prize: string; places: number; hint?: string };

/** RFC 4180-style rows: quoted fields, "" as an escaped quote, commas or semicolons, CRLF or LF. */
function csvRows(src: string): string[][] {
  const s = src.replace(/^\uFEFF/, "");
  const sep = (s.split(/\r?\n/, 1)[0].match(/;/g)?.length ?? 0) > (s.split(/\r?\n/, 1)[0].match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

const HEADER = ["question", "answer", "prize", "places", "hint"] as const;

/**
 * CSV with the columns question, answer, prize (XLM per place), places and an optional hint. A header row is
 * optional (in any column order when present). Returns every row error at once, with its line number.
 */
export function parseEventCsv(src: string): { ok: true; chests: CsvChest[] } | { ok: false; errors: string[] } {
  const rows = csvRows(src);
  if (rows.length === 0) return { ok: false, errors: ["The file is empty."] };
  const head = rows[0].map((c) => c.trim().toLowerCase());
  const hasHeader = head.includes("question") && head.includes("answer");
  const col = (name: (typeof HEADER)[number]) => (hasHeader ? head.indexOf(name) : HEADER.indexOf(name));
  if (hasHeader) for (const need of ["prize", "places"] as const) if (col(need) < 0) return { ok: false, errors: [`The header is missing the "${need}" column.`] };
  const data = hasHeader ? rows.slice(1) : rows;
  if (data.length === 0) return { ok: false, errors: ["The file has a header but no chests."] };
  if (data.length > EVENT_LIMITS.maxChestsPerEvent) return { ok: false, errors: [`An event has at most ${EVENT_LIMITS.maxChestsPerEvent} chests; the file has ${data.length}.`] };
  const errors: string[] = [];
  const chests: CsvChest[] = [];
  data.forEach((r, i) => {
    const line = i + (hasHeader ? 2 : 1);
    const get = (name: (typeof HEADER)[number]) => (col(name) >= 0 ? (r[col(name)] ?? "").trim() : "");
    const question = get("question");
    const answer = get("answer");
    const prize = get("prize").replace(",", ".");
    const places = Number(get("places"));
    if (!question) errors.push(`Line ${line}: the question is empty.`);
    else if (question.length > EVENT_RULES.questionMax) errors.push(`Line ${line}: the question is longer than ${EVENT_RULES.questionMax} characters.`);
    if (!answer) errors.push(`Line ${line}: the answer is empty.`);
    const stroops = xlmToStroops(prize);
    if (stroops === null || stroops <= BigInt(0)) errors.push(`Line ${line}: "${get("prize")}" is not a valid prize in XLM.`);
    if (!Number.isSafeInteger(places) || places < 1 || places > EVENT_RULES.maxPlaces) errors.push(`Line ${line}: places must be a whole number between 1 and ${EVENT_RULES.maxPlaces}.`);
    const hint = get("hint");
    if (hint.length > EVENT_RULES.hintMax) errors.push(`Line ${line}: the hint is longer than ${EVENT_RULES.hintMax} characters.`);
    chests.push({ question, answer, prize, places, ...(hint ? { hint } : {}) });
  });
  return errors.length ? { ok: false, errors } : { ok: true, chests };
}
