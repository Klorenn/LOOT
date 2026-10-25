import test from "node:test";
import assert from "node:assert/strict";
import { Address, StrKey, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { decodeEvent, encodeEvent, keepClaimed, mergeEvents, rangeKey } from "./claims-codec.ts";

const cid = (n) => StrKey.encodeContract(Buffer.alloc(32, n));
const CHEST = cid(3);
const LEGACY = cid(4);
const sym = (s) => xdr.ScVal.scvSymbol(s);
const ev = (id, ledger, contractId, topic1) => ({
  id, ledger, ledgerClosedAt: "2026-10-25T00:00:00Z", txHash: "ab".repeat(32), contractId,
  topic: [sym("claimed"), topic1], value: nativeToScVal([new Address(cid(9)), 1, 10n], { type: ["address", "u32", "i128"] }),
});

test("encode/decode roundtrip keeps the fields chain.ts parses", () => {
  const e = ev("0001-1", 5, CHEST, new Address(CHEST).toScVal());
  const back = decodeEvent(JSON.parse(JSON.stringify(encodeEvent("claimed", e))));
  assert.equal(back.ledger, 5);
  assert.equal(back.txHash, e.txHash);
  assert.equal(back.topic[1].toXDR("base64"), e.topic[1].toXDR("base64"));
  assert.equal(back.value.toXDR("base64"), e.value.toXDR("base64"));
});
test("keepClaimed: only the chest itself may emit its claimed event", () => {
  const t = new Address(CHEST).toScVal();
  assert.equal(keepClaimed(CHEST, t, LEGACY), true);
  assert.equal(keepClaimed(cid(8), t, LEGACY), false); // contrato ajeno copiando el topic
  assert.equal(keepClaimed("", t, LEGACY), false);
});
test("keepClaimed: legacy u64 id only from the legacy registry", () => {
  const t = nativeToScVal(7n, { type: "u64" });
  assert.equal(keepClaimed(LEGACY, t, LEGACY), true);
  assert.equal(keepClaimed(CHEST, t, LEGACY), false);
  assert.equal(keepClaimed(LEGACY, t, ""), false);
});
test("mergeEvents dedupes by id and sorts by ledger", () => {
  const a = (id, ledger) => ({ id, kind: "claimed", contractId: CHEST, ledger, closedAt: "", txHash: "", topic: [], value: "" });
  const m = mergeEvents([[a("b", 9), a("a", 3)], [a("a", 3), a("c", 5)]]);
  assert.deepEqual(m.map((x) => x.id), ["a", "c", "b"]);
});
test("rangeKey sorts lexicographically by ledger", () => {
  assert.ok(rangeKey(99, 120) < rangeKey(1000, 1100));
});
