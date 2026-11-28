import { hash } from "@stellar/stellar-sdk";

/** Trim, lowercase, strip accents and whitespace. Same rule when creating and solving a chest. */
export function normalizeAnswer(answer: string): string {
  return answer
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/g, "");
}

export const bytesToHex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

export function hexToBytes(h: string): Uint8Array {
  if (h.length % 2) h = "0" + h;
  return Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
}

/** kdf "v1": numbers as-is, text as SHA-256 with the top byte zeroed. No Buffer: runs in the browser. */
export function answerToField(answer: string): bigint {
  const trimmed = answer.trim();
  if (/^\d+$/.test(trimmed)) return BigInt(trimmed);
  const arr = Uint8Array.from(hash(new TextEncoder().encode(trimmed) as unknown as Parameters<typeof hash>[0]));
  arr[0] = 0;
  return BigInt("0x" + bytesToHex(arr));
}

/** Random 31-byte (< 2^248) salt as a field element. */
export function randomSalt(): bigint {
  return BigInt("0x" + bytesToHex(crypto.getRandomValues(new Uint8Array(31))));
}
