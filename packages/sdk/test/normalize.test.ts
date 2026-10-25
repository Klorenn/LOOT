import { test } from "node:test";
import assert from "node:assert/strict";
import {
  answerToField,
  fingerprintAnswer,
  normalizeAnswer,
  saltFromQuestion,
  addressField,
  quoteCreate,
  xlmToStroops,
  stroopsToXlm,
} from "../src/index.js";

test("normalizeAnswer: trim, lowercase, strip accents, remove all spaces", () => {
  const variants = [
    "Mazières", // precomposed
    "mazieres",
    " MAZIERES ",
    "Mazières", // combining grave accent
    "Maz iè res",
  ];
  const fields = variants.map((v) => answerToField(normalizeAnswer(v)));
  for (const f of fields) assert.equal(f, fields[0]);
  assert.equal(normalizeAnswer(variants[0]), "mazieres");
});

test("same fingerprint for every spelling of the answer", async () => {
  const salt = saltFromQuestion("Which test question?");
  const fps = await Promise.all(
    ["Mazières", "mazieres", " MAZIERES ", "Mazières"].map(
      async (a) => (await fingerprintAnswer(a, salt)).fingerprintHex,
    ),
  );
  for (const f of fps) assert.equal(f, fps[0]);
});

test("numeric answers keep their numeric field value", () => {
  assert.equal(answerToField(normalizeAnswer(" 8 ")), 8n);
});

test("addressField: stable, in-field (byte 0 is 0)", () => {
  const a = addressField("GCTQ4VSCCWCOPBUCZF2RM5S6TFAM3GBXSS3MQG4OAF5PIMQU2GOSM323");
  assert.equal(a.hex.length, 64);
  assert.equal(a.hex.slice(0, 2), "00");
});

test("xlm <-> stroops", () => {
  assert.equal(xlmToStroops("0.018"), 180_000n);
  assert.equal(stroopsToXlm(60_180_000n), "6.018");
});

test("quoteCreate: exact reserve and total (offline fallback config)", async () => {
  // unreachable RPC -> falls back to default fee config and the fallback network estimate
  const q = await quoteCreate(
    { amountPerSlotXlm: 10, slots: 5, durationDays: 30 },
    { rpcUrl: "http://127.0.0.1:9" },
  );
  assert.equal(q.prizeXlm, "50");
  assert.equal(q.creationFeeXlm, "5");
  assert.equal(q.feeReserveXlm, "1.5"); // 50 * 0.1% * 30
  assert.equal(q.networkEstimateFromSimulation, false);
  assert.equal(q.totalXlm, "57");
});
