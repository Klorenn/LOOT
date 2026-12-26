import { describe, expect, it } from "vitest";
import { parseEventCsv, parseEventInput, stroopsToXlm } from "./event-plan";

const NOW = 1_800_000_000;
const fp = (n: number) => n.toString(16).padStart(64, "0");
const chest = (n: number, over: Record<string, unknown> = {}) => ({ question: `Q${n}`, fingerprintHex: fp(n), salt: String(1000 + n), prize: "1", places: 2, ...over });
const body = (over: Record<string, unknown> = {}) => ({ title: "Meetup", deadline: NOW + 3600, chests: [chest(1), chest(2)], ...over });

describe("parseEventInput", () => {
  it("accepts a valid event and totals prize × places in stroops", () => {
    const r = parseEventInput(body(), NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.totalStroops).toBe(BigInt(40_000_000));
    expect(r.input.chests[0]).toEqual({ question: "Q1", fingerprintHex: fp(1), salt: "1001", prizeStroops: BigInt(10_000_000), places: 2 });
  });
  it("20 chests pass, 21 are refused with the limit code", () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => chest(i + 1, { prize: "0.5", places: 1 }));
    expect(parseEventInput(body({ chests: many(20) }), NOW).ok).toBe(true);
    const r = parseEventInput(body({ chests: many(21) }), NOW);
    expect(r).toMatchObject({ ok: false, code: "too_many_chests" });
  });
  it("200 XLM in total passes, one stroop more is refused", () => {
    const four = (last: string) => [chest(1, { prize: "50", places: 1 }), chest(2, { prize: "50", places: 1 }), chest(3, { prize: "50", places: 1 }), chest(4, { prize: last, places: 1 })];
    expect(parseEventInput(body({ chests: four("50") }), NOW).ok).toBe(true);
    const five = [...four("50"), chest(5, { prize: "0.0000001", places: 1 })];
    expect(parseEventInput(body({ chests: five }), NOW)).toMatchObject({ ok: false, code: "over_total_xlm" });
  });
  it("a single chest above 50 XLM (prize × places) is refused: the contract would reject it", () => {
    expect(parseEventInput(body({ chests: [chest(1, { prize: "5", places: 10 })] }), NOW).ok).toBe(true);
    expect(parseEventInput(body({ chests: [chest(1, { prize: "5.1", places: 10 })] }), NOW)).toMatchObject({ ok: false, code: "bad_request" });
  });
  it("refuses a deadline too close, too far or malformed", () => {
    expect(parseEventInput(body({ deadline: NOW + 599 }), NOW).ok).toBe(false);
    expect(parseEventInput(body({ deadline: NOW + 600 }), NOW).ok).toBe(true);
    expect(parseEventInput(body({ deadline: NOW + 30 * 86400 + 1 }), NOW).ok).toBe(false);
    expect(parseEventInput(body({ deadline: "soon" }), NOW).ok).toBe(false);
  });
  it("refuses bad fields: title, question, fingerprint, salt, prize, places, duplicates", () => {
    for (const b of [
      body({ title: "" }),
      body({ title: "x".repeat(81) }),
      body({ chests: [] }),
      body({ chests: [chest(1, { question: " " })] }),
      body({ chests: [chest(1, { fingerprintHex: "zz" })] }),
      body({ chests: [chest(1, { salt: "0x12" })] }),
      body({ chests: [chest(1, { prize: "0" })] }),
      body({ chests: [chest(1, { prize: "-1" })] }),
      body({ chests: [chest(1, { places: 0 })] }),
      body({ chests: [chest(1, { places: 1.5 })] }),
      body({ chests: [chest(1), chest(1)] }),
      null,
    ])
      expect(parseEventInput(b, NOW).ok).toBe(false);
  });
  it("never carries an answer through, even if one is sent", () => {
    const r = parseEventInput(body({ chests: [chest(1, { answer: "secret" })] }), NOW);
    expect(r.ok && JSON.stringify(r.input, (_k, v) => (typeof v === "bigint" ? String(v) : v))).not.toContain("secret");
  });
});

describe("stroopsToXlm", () => {
  it("prints exact decimals", () => {
    expect(stroopsToXlm(BigInt(10_000_000))).toBe("1");
    expect(stroopsToXlm(BigInt(5_000_000))).toBe("0.5");
    expect(stroopsToXlm(BigInt(2_000_000_001))).toBe("200.0000001");
  });
});

describe("parseEventCsv", () => {
  it("reads rows without a header in the documented column order", () => {
    const r = parseEventCsv("Capital of Chile?,santiago de chile,0.5,10,Starts with S\nSecond,another long answer,1,2\n");
    expect(r).toEqual({
      ok: true,
      chests: [
        { question: "Capital of Chile?", answer: "santiago de chile", prize: "0.5", places: 10, hint: "Starts with S" },
        { question: "Second", answer: "another long answer", prize: "1", places: 2 },
      ],
    });
  });
  it("reads a header in any order, quoted fields, semicolons and a BOM", () => {
    const r = parseEventCsv('\uFEFFplaces;prize;answer;question\r\n3;0,5;"the ""quoted"" answer";"Hello; world"\r\n');
    expect(r).toEqual({ ok: true, chests: [{ question: "Hello; world", answer: 'the "quoted" answer', prize: "0.5", places: 3 }] });
  });
  it("reports every bad line with its number", () => {
    const r = parseEventCsv("question,answer,prize,places\n,ans,1,1\nQ,,x,0\n");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors).toEqual([
      "Line 2: the question is empty.",
      "Line 3: the answer is empty.",
      'Line 3: "x" is not a valid prize in XLM.',
      "Line 3: places must be a whole number between 1 and 1000.",
    ]);
  });
  it("refuses an empty file, a header alone, a missing column and more than 20 chests", () => {
    expect(parseEventCsv(" \n").ok).toBe(false);
    expect(parseEventCsv("question,answer,prize,places\n").ok).toBe(false);
    expect(parseEventCsv("question,answer,prize\nQ,a,1\n").ok).toBe(false);
    expect(parseEventCsv(Array.from({ length: 21 }, (_, i) => `Q${i},answer ${i},1,1`).join("\n")).ok).toBe(false);
  });
});
