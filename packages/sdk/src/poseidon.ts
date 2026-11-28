import { buildPoseidon } from "circomlibjs";
import { normalizeAnswer } from "./answer.js";
import { deriveAnswerField, type Kdf } from "./kdf.js";

let poseidonPromise: Promise<Awaited<ReturnType<typeof buildPoseidon>>> | null = null;
const poseidon = () => (poseidonPromise ??= buildPoseidon());

export async function poseidon2(a: bigint, b: bigint): Promise<bigint> {
  const p = await poseidon();
  return p.F.toObject(p([a, b])) as bigint;
}

export function fieldToHex(fe: bigint | string): string {
  return BigInt(fe).toString(16).padStart(64, "0");
}

/**
 * Fingerprint = Poseidon(answerField, salt): what `create_chest` stores. Normalizes the answer first and derives
 * the field with `kdf` (default "v1"; new registry v2 chests should use "argon2id-v1").
 */
export async function fingerprintAnswer(
  answer: string,
  salt: bigint | string,
  kdf: Kdf = "v1",
): Promise<{ fingerprintHex: string; normalized: string }> {
  const normalized = normalizeAnswer(answer);
  const s = BigInt(salt);
  const fe = await deriveAnswerField(normalized, s, kdf);
  return { fingerprintHex: fieldToHex(await poseidon2(fe, s)), normalized };
}
