import { describe, expect, it } from "vitest";
import { argon2id as nobleArgon2id } from "@noble/hashes/argon2.js";
import {
  ARGON2ID_V1,
  UnknownKdfError,
  answerToField,
  deriveAnswerField,
  fingerprintAnswer,
  normalizeAnswer,
  parseKdf,
  randomSalt,
  saltBytes,
} from "../src/index.js";

const BN254_R = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
const hex = (u: Uint8Array) => Array.from(u, (x) => x.toString(16).padStart(2, "0")).join("");

describe("normalizeAnswer", () => {
  it("trims, lowercases, strips accents and whitespace", () => {
    expect(normalizeAnswer("  Ñandú 42 ")).toBe("nandu42");
    expect(normalizeAnswer("Lisboa")).toBe("lisboa");
    expect(normalizeAnswer("The Third Door")).toBe("thethirddoor");
  });
});

describe("answerToField (kdf v1)", () => {
  it("takes numbers as-is", () => expect(answerToField(" 8 ")).toBe(8n));
  it("sha256 with the top byte zeroed for text, below the BN254 modulus", () => {
    const f = answerToField("lisboa");
    expect(f < BN254_R).toBe(true);
    expect(f).toBeGreaterThan(0n);
    expect(f.toString(16).length).toBeLessThanOrEqual(62);
  });
});

describe("kdf argon2id-v1 (shared vectors with app/lib/kdf.test.ts)", () => {
  it("pinned parameters never change", () => {
    expect(ARGON2ID_V1).toEqual({ memoryKiB: 19456, iterations: 2, parallelism: 1, hashLength: 32 });
  });

  it("pinned vector", async () => {
    expect((await deriveAnswerField("thethirddoorontheleft", 123456789n, "argon2id-v1")).toString()).toBe(
      "47712982417066414512386738614615183116212138226099077485885352066141081121",
    );
  });

  it.each([
    ["thethirddoorontheleft", 123456789n],
    [normalizeAnswer("  Ñandú 42 "), (1n << 247n) + 5n],
    ["8", 7n],
  ])("matches an independent argon2id implementation (%s)", async (n, salt) => {
    const out = nobleArgon2id(new TextEncoder().encode(n), saltBytes(salt), {
      t: 2,
      m: 19456,
      p: 1,
      dkLen: 32,
    });
    out[0] = 0;
    const v = await deriveAnswerField(n, salt, "argon2id-v1");
    expect(v).toBe(BigInt("0x" + hex(out)));
    expect(v < BN254_R).toBe(true);
  });

  it("depends on the salt", async () => {
    expect(await deriveAnswerField("same", 1n, "argon2id-v1")).not.toBe(await deriveAnswerField("same", 2n, "argon2id-v1"));
  });

  it("v1 (and absent) keeps the old derivation", async () => {
    expect(await deriveAnswerField("lisboa", 7n, "v1")).toBe(answerToField("lisboa"));
    expect(await deriveAnswerField("8", 7n, parseKdf(undefined))).toBe(8n);
  });

  it("unknown kdf is refused, never hashed", async () => {
    expect(() => parseKdf("argon2id-v9")).toThrow(UnknownKdfError);
    expect(parseKdf("argon2id-v1")).toBe("argon2id-v1");
    expect(parseKdf(null)).toBe("v1");
    await expect(deriveAnswerField("x", 1n, "nope" as never)).rejects.toThrow(UnknownKdfError);
  });

  it("salt encoding is 31 big-endian bytes", () => {
    expect(hex(saltBytes(258n))).toBe("00".repeat(29) + "0102");
    expect(() => saltBytes(1n << 248n)).toThrow();
    expect(() => saltBytes(-1n)).toThrow();
  });
});

describe("fingerprintAnswer / randomSalt", () => {
  it("is Poseidon(answerField, salt), 64 hex chars, normalizes first", async () => {
    const a = await fingerprintAnswer("Lisboa ", 7n, "v1");
    const b = await fingerprintAnswer("lisboa", 7n, "v1");
    expect(a.fingerprintHex).toBe(b.fingerprintHex);
    expect(a.fingerprintHex).toMatch(/^[0-9a-f]{64}$/);
    expect(a.normalized).toBe("lisboa");
    const c = await fingerprintAnswer("lisboa", 8n, "v1");
    expect(c.fingerprintHex).not.toBe(a.fingerprintHex);
  });

  it("depends on the kdf", async () => {
    const v1 = await fingerprintAnswer("lisboa", 7n, "v1");
    const ar = await fingerprintAnswer("lisboa", 7n, "argon2id-v1");
    expect(ar.fingerprintHex).not.toBe(v1.fingerprintHex);
  });

  it("randomSalt is < 2^248 and varies", () => {
    const s = randomSalt();
    expect(s < 1n << 248n).toBe(true);
    expect(randomSalt()).not.toBe(s);
  });
});

describe("parity with the app (vectors computed with app/lib)", () => {
  it("v1 answerToField('lisboa')", () => {
    expect(answerToField("lisboa").toString()).toBe(
      "429097790601191941487177840792825793727928741531295526994677981544603349974",
    );
  });
  it("fingerprintAnswer for a fixed answer and salt, both kdfs", async () => {
    const v1 = await fingerprintAnswer("The Third Door", 123456789n, "v1");
    expect(v1.fingerprintHex).toBe("01d651290ca579e5f57dc336688176877941a6e4002cd208abed9813a02eb6b6");
    const ar = await fingerprintAnswer("The Third Door", 123456789n, "argon2id-v1");
    expect(ar.fingerprintHex).toBe("225dd124057a0d98f594921a73c5db86e824f15f6b29e3a813889085f11aecef");
  });
});
