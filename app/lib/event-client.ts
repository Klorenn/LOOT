"use client";

import { normalizeAnswer, randomSalt } from "./answer";
import { answerBlockError } from "./answer-strength";
import { EVENT_LIMITS, xlmToStroops } from "./event-caps";
import { EVENT_RULES, stroopsToXlm } from "./event-plan";
import { KDF_ARGON2ID_V1, deriveAnswerField } from "./kdf";
import { fieldToHex, poseidon2 } from "./zk";

/**
 * Browser half of event creation. The answers stay here: each one becomes a fingerprint
 * (Poseidon(argon2id(answer, salt), salt), the same derivation a normal chest uses) and only the fingerprint and
 * the salt are sent. The salt is what the QR link carries.
 */
export type EventRow = { question: string; answer: string; prize: string; places: string; hint: string };
export const emptyRow = (): EventRow => ({ question: "", answer: "", prize: "0.5", places: "10", hint: "" });

export type FormState = { title: string; closes: string; rows: EventRow[] };

/** Totals for the summary line; null total when a row does not parse yet. */
export function planTotals(rows: EventRow[]): { chests: number; totalStroops: bigint | null } {
  let total = BigInt(0);
  for (const r of rows) {
    const p = xlmToStroops(r.prize.replace(",", "."));
    const n = Number(r.places);
    if (p === null || !Number.isSafeInteger(n) || n < 1) return { chests: rows.length, totalStroops: null };
    total += p * BigInt(n);
  }
  return { chests: rows.length, totalStroops: total };
}

/** Every problem the organizer can fix before anything is sent, keyed by field (`title`, `closes`, `q3`, `a3`, `p3`, `n3`, `total`). */
export function formErrors(f: FormState, nowMs: number): Record<string, string> {
  const e: Record<string, string> = {};
  if (!f.title.trim()) e.title = "Give the event a title.";
  else if (f.title.trim().length > EVENT_RULES.titleMax) e.title = `At most ${EVENT_RULES.titleMax} characters.`;
  const closes = Date.parse(f.closes);
  if (!Number.isFinite(closes)) e.closes = "Pick when the event closes.";
  else if (closes < nowMs + EVENT_RULES.minDeadlineSecs * 1000) e.closes = "The event must stay open for at least 10 minutes.";
  else if (closes > nowMs + EVENT_RULES.maxDeadlineSecs * 1000) e.closes = "The event can stay open for at most 30 days.";
  if (f.rows.length === 0) e.total = "Add at least one chest.";
  if (f.rows.length > EVENT_LIMITS.maxChestsPerEvent) e.total = `An event has at most ${EVENT_LIMITS.maxChestsPerEvent} chests.`;
  const answers = new Set<string>();
  f.rows.forEach((r, i) => {
    if (!r.question.trim()) e[`q${i}`] = "Write the question.";
    else if (r.question.trim().length > EVENT_RULES.questionMax) e[`q${i}`] = `At most ${EVENT_RULES.questionMax} characters.`;
    const n = normalizeAnswer(r.answer);
    if (!n) e[`a${i}`] = "Write the answer.";
    else {
      const weak = answerBlockError(r.answer, true);
      if (weak) e[`a${i}`] = weak;
      else if (answers.has(n)) e[`a${i}`] = "Another chest already uses this answer.";
      answers.add(n);
    }
    const p = xlmToStroops(r.prize.replace(",", "."));
    const places = Number(r.places);
    if (p === null || p <= BigInt(0)) e[`p${i}`] = "Prize in XLM, for example 0.5.";
    if (!Number.isSafeInteger(places) || places < 1 || places > EVENT_RULES.maxPlaces) e[`n${i}`] = "A whole number of places, 1 or more.";
    if (p !== null && Number.isSafeInteger(places) && places >= 1 && p * BigInt(places) > EVENT_RULES.maxChestStroops)
      e[`p${i}`] = "A chest holds at most 50 XLM in total (prize × places).";
    if (r.hint.trim().length > EVENT_RULES.hintMax) e[`q${i}`] ??= "The hint is too long.";
  });
  const t = planTotals(f.rows).totalStroops;
  if (t !== null && t > EVENT_LIMITS.maxTotalStroopsPerEvent) e.total = `The event holds at most 200 XLM in total; this one adds up to ${stroopsToXlm(t)}.`;
  return e;
}

export async function fingerprintOf(answer: string, salt: bigint): Promise<string> {
  return fieldToHex(await poseidon2(await deriveAnswerField(normalizeAnswer(answer), salt, KDF_ARGON2ID_V1), salt));
}

/** The request body for POST /api/event. `onRow` reports progress (argon2id takes a moment per answer on a phone). */
export async function buildEventBody(f: FormState, onRow?: (done: number, of: number) => void, salt: () => bigint = randomSalt) {
  const chests = [];
  for (const [i, r] of f.rows.entries()) {
    const s = salt();
    chests.push({
      question: r.question.trim(),
      ...(r.hint.trim() ? { hint: r.hint.trim() } : {}),
      fingerprintHex: await fingerprintOf(r.answer, s),
      salt: s.toString(),
      prize: r.prize.replace(",", ".").trim(),
      places: Number(r.places),
    });
    onRow?.(i + 1, f.rows.length);
  }
  return { title: f.title.trim(), deadline: Math.floor(Date.parse(f.closes) / 1000), chests };
}

export class EventApiError extends Error {
  constructor(message: string, readonly code: string, readonly status: number) {
    super(message);
  }
}
const JSON_HEADERS = { "content-type": "application/json" };
async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, { cache: "no-store", ...init });
  const j = (await r.json().catch(() => ({}))) as { error?: string; code?: string };
  if (!r.ok) {
    const msg = r.status === 401 ? "Your organizer session ended. Sign in again." : j.error || "Something went wrong. Try again.";
    throw new EventApiError(msg, j.code ?? "error", r.status);
  }
  return j as T;
}

export type PublicEvent = {
  code: string;
  title: string;
  deadline: number;
  totalXlm: string;
  chests: { index: number; question: string; prizeXlm: string; places: number; chestCode: string | null; salt?: string }[];
};

export const createEventRequest = (body: unknown) => api<{ code: string; chests: number }>("/api/event", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(body) });
export const myEvents = () => api<{ events: PublicEvent[] }>("/api/event").then((r) => r.events);
export const eventSheet = (code: string) => api<PublicEvent>(`/api/event/${code}/sheet`);

/** Creates chest `index`, waiting through "still being created" answers. */
export async function createChestRequest(code: string, index: number, sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))): Promise<{ chestCode: string }> {
  for (let tries = 0; ; tries++) {
    try {
      return await api<{ chestCode: string }>(`/api/event/${code}/chests`, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ index }) });
    } catch (e) {
      if (!(e instanceof EventApiError) || e.code !== "pending" || tries >= 30) throw e;
      await sleep(5000);
    }
  }
}

/** The link a QR carries: the chest page plus the salt in the fragment (never sent to a server). */
export const chestLink = (origin: string, chestCode: string, salt: string) => `${origin}/chest/${chestCode}#s=${salt}`;

export const CSV_TEMPLATE = [
  "question,answer,prize,places,hint",
  '"What is written on the door of the main room?","the exact phrase on the door",0.5,10,"Look up when you walk in"',
  '"Which booth gives out the blue stickers?","name of the booth with blue stickers",1,5,',
].join("\n");
