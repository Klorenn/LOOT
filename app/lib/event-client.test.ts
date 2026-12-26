import { describe, expect, it } from "vitest";
import { buildEventBody, chestLink, fingerprintOf, formErrors, planTotals, type FormState } from "./event-client";
import { parseEventCsv, parseEventInput } from "./event-plan";
import { CSV_TEMPLATE } from "./event-client";
import { normalizeAnswer } from "./answer";
import { deriveAnswerField } from "./kdf";
import { poseidon2, fieldToHex } from "./zk";

const NOW = Date.UTC(2026, 11, 22, 10);
const row = (over = {}) => ({ question: "Where?", answer: "the third door on the left", prize: "0.5", places: "10", hint: "", ...over });
const form = (over: Partial<FormState> = {}): FormState => ({ title: "Meetup", closes: new Date(NOW + 3 * 3600_000).toISOString(), rows: [row()], ...over });

describe("formErrors", () => {
  it("a valid form has none", () => expect(formErrors(form(), NOW)).toEqual({}));
  it("flags each field", () => {
    const e = formErrors(form({ title: " ", closes: "", rows: [row({ question: "", answer: "", prize: "x", places: "0" })] }), NOW);
    expect(Object.keys(e).sort()).toEqual(["a0", "closes", "n0", "p0", "q0", "title"]);
  });
  it("blocks trivial answers and duplicates (after normalization)", () => {
    expect(formErrors(form({ rows: [row({ answer: "1234" })] }), NOW).a0).toBeTruthy();
    const e = formErrors(form({ rows: [row(), row({ answer: " The Third DOOR on the left " })] }), NOW);
    expect(e.a1).toMatch(/already uses/);
  });
  it("enforces 20 chests, 200 XLM per event and 50 XLM per chest", () => {
    expect(formErrors(form({ rows: Array.from({ length: 21 }, (_, i) => row({ answer: `a long answer number ${i}` })) }), NOW).total).toMatch(/20 chests/);
    expect(formErrors(form({ rows: [row({ prize: "6", places: "10" })] }), NOW).p0).toMatch(/50 XLM/);
    const five = Array.from({ length: 5 }, (_, i) => row({ answer: `a long answer number ${i}`, prize: "50", places: "1" }));
    expect(formErrors(form({ rows: five }), NOW).total).toMatch(/200 XLM/);
  });
  it("deadline window", () => {
    expect(formErrors(form({ closes: new Date(NOW + 60_000).toISOString() }), NOW).closes).toBeTruthy();
    expect(formErrors(form({ closes: new Date(NOW + 31 * 86400_000).toISOString() }), NOW).closes).toBeTruthy();
  });
});

describe("planTotals", () => {
  it("sums prize × places and accepts a decimal comma", () => {
    expect(planTotals([row(), row({ prize: "1,5", places: "2" })])).toEqual({ chests: 2, totalStroops: BigInt(80_000_000) });
    expect(planTotals([row({ prize: "?" })]).totalStroops).toBeNull();
  });
});

describe("buildEventBody", () => {
  it("sends fingerprints and salts, never the answer, and the server accepts the body", async () => {
    let s = BigInt(1000);
    const body = await buildEventBody(form({ rows: [row(), row({ answer: "another long answer", hint: " look up " })] }), undefined, () => ++s);
    expect(JSON.stringify(body)).not.toContain("third door");
    expect(body.chests[1]).toMatchObject({ salt: "1002", hint: "look up", places: 10, prize: "0.5" });
    // same derivation as a normal chest (create page / claim circuit input)
    const field = await deriveAnswerField(normalizeAnswer("the third door on the left"), BigInt(1001), "argon2id-v1");
    expect(body.chests[0].fingerprintHex).toBe(fieldToHex(await poseidon2(field, BigInt(1001))));
    expect(parseEventInput(body, Math.floor(NOW / 1000)).ok).toBe(true);
  });
  it("normalization: case and spacing do not change the fingerprint; the salt does", async () => {
    const a = await fingerprintOf("The Third Door", BigInt(7));
    expect(await fingerprintOf("  the third DOOR ", BigInt(7))).toBe(a);
    expect(await fingerprintOf("The Third Door", BigInt(8))).not.toBe(a);
  });
});

describe("links and template", () => {
  it("the QR link keeps the salt in the fragment", () => {
    expect(chestLink("https://x.test", "abcd1234", "99")).toBe("https://x.test/chest/abcd1234#s=99");
  });
  it("the CSV template parses", () => {
    const r = parseEventCsv(CSV_TEMPLATE);
    expect(r.ok && r.chests.length).toBe(2);
  });
});
