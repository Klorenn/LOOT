/** Single source of truth for normalization + answer field: @chestzk/sdk. */
export { answerToField, normalizeAnswer } from "@chestzk/sdk";

export function randomSalt(): bigint {
  const rnd = crypto.getRandomValues(new Uint8Array(31));
  return BigInt(
    "0x" + [...rnd].map((b) => b.toString(16).padStart(2, "0")).join(""),
  );
}
