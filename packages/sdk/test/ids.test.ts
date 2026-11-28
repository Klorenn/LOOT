import { describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import {
  V2_REF_OFFSET,
  circuitChestId,
  groupIdOf,
  recipientField,
  refOf,
  splitRef,
} from "../src/index.js";

describe("refs", () => {
  it("round-trips v1 and v2", () => {
    expect(refOf(1, 7)).toBe(7);
    expect(refOf(2, 51)).toBe(V2_REF_OFFSET + 51);
    expect(splitRef(7)).toEqual({ version: 1, id: 7 });
    expect(splitRef(V2_REF_OFFSET + 51)).toEqual({ version: 2, id: 51 });
  });
  it("rejects bad ids", () => {
    expect(() => refOf(2, -1)).toThrow();
    expect(() => refOf(1, V2_REF_OFFSET)).toThrow();
    expect(() => splitRef(1.5)).toThrow();
  });
});

describe("circuit chest id", () => {
  it("v2 requires the on-chain group_id", () => {
    expect(circuitChestId(V2_REF_OFFSET + 51, null)).toBeNull();
    expect(circuitChestId(V2_REF_OFFSET + 51, 40)).toBe("40");
  });
  it("v1 uses the chest id", () => expect(circuitChestId(7, undefined)).toBe("7"));
  it("groupIdOf falls back to the id", () => {
    expect(groupIdOf({ id: 5 })).toBe(5);
    expect(groupIdOf({ id: 5, groupId: 3 })).toBe(3);
  });
});

describe("recipientField", () => {
  it("is deterministic, 248-bit, per address", () => {
    const a = Keypair.random().publicKey();
    const f = recipientField(a);
    expect(f.hex).toHaveLength(64);
    expect(f.hex.slice(0, 2)).toBe("00");
    expect(f.decimal).toBe(BigInt("0x" + f.hex).toString());
    expect(recipientField(a)).toEqual(f);
    expect(recipientField(Keypair.random().publicKey()).hex).not.toBe(f.hex);
  });
});

describe("parity with the app and the contract (vectors computed with app/lib)", () => {
  it("recipientField matches app/lib/recipient.ts (= contract field_from_address)", () => {
    const f = recipientField("GADNYHTC5RSY4WGE2NOMNPKNQ3EDVL7Q4NPKIUEHGUW55DXT6ND5I2PP");
    expect(f.hex).toBe("00698ff068a5cb70c6a57edcca6dc9341d6f7a2eb457824c0a74f0716c44c46f");
    expect(f.decimal).toBe("186512372937203834230023430517634654078896954529733172642789193034406085743");
  });
});
