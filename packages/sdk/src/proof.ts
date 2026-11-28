import type { Groth16Proof } from "snarkjs";
import * as snarkjs from "snarkjs";
import { hexToBytes, normalizeAnswer } from "./answer.js";
import { circuitChestId } from "./ids.js";
import { deriveAnswerField, parseKdf, type Kdf } from "./kdf.js";
import { fieldToHex, poseidon2 } from "./poseidon.js";
import { recipientField } from "./ids.js";

export type ChestProofHex = {
  a: string; // 64-byte hex
  b: string; // 128-byte hex
  c: string; // 64-byte hex
};

const feHex = (s: string) => BigInt(s).toString(16).padStart(64, "0");

/** snarkjs proof -> wire format of the Soroban verifier (ethereum-uncompressed; G2 coordinates swapped). */
export function snarkToContractProof(proof: Pick<Groth16Proof, "pi_a" | "pi_b" | "pi_c">): ChestProofHex {
  const a = feHex(proof.pi_a[0]) + feHex(proof.pi_a[1]);
  const b =
    feHex(proof.pi_b[0][1]) + feHex(proof.pi_b[0][0]) + feHex(proof.pi_b[1][1]) + feHex(proof.pi_b[1][0]);
  const c = feHex(proof.pi_c[0]) + feHex(proof.pi_c[1]);
  return { a, b, c };
}

/** A circuit asset: file path (Node), URL (http/https/file), or the raw bytes. */
export type Asset = string | URL | Uint8Array;

export type ProveClaimInput = {
  answer: string;
  /** Chest salt (decimal field element) from the chest metadata. */
  salt: bigint | string;
  /** The chest's kdf tag; absent = "v1". Unknown tags throw. */
  kdf?: Kdf | string | null;
  /** `Chest.group_id` read from the registry (the circuit's `chestId` input). */
  groupId: bigint | number | string;
  /** G... or C... address that will receive the prize (bound into the proof). */
  recipient: string;
  wasm: Asset;
  zkey: Asset;
  /** Private nullifier seed. Random by default; keep it only if you want a reproducible nullifier. */
  playerSecret?: bigint | string;
  /** Keep snarkjs worker threads alive (default: terminate them in Node so the process can exit). */
  keepWorkers?: boolean;
};

export type ProveClaimResult = {
  /** Contract-ready proof (a: 64 B, b: 128 B, c: 64 B). */
  proof: { a: Uint8Array; b: Uint8Array; c: Uint8Array };
  /** BytesN<32>: Poseidon(playerSecret, groupId). */
  nullifier: Uint8Array;
  /** [fingerprint, nullifier, chestId, recipient], decimal strings. */
  publicSignals: string[];
  fingerprintHex: string;
  nullifierHex: string;
  /** Raw snarkjs proof (for off-chain verification). */
  snarkProof: Groth16Proof;
};

type SnarkAsset = string | { type: "mem"; data: Uint8Array };

async function loadAsset(a: Asset): Promise<SnarkAsset> {
  if (a instanceof Uint8Array) return { type: "mem", data: a };
  const isUrl = a instanceof URL;
  const href = isUrl ? a.href : a;
  if (isUrl && a.protocol === "file:") {
    // no node:url import (keeps bundlers happy): file URL -> path
    const path = decodeURIComponent(a.pathname);
    return /^\/[A-Za-z]:\//.test(path) ? path.slice(1) : path;
  }
  if (isUrl || /^https?:\/\//i.test(href)) {
    const res = await fetch(href);
    if (!res.ok) throw new Error(`could not fetch circuit asset ${href}: HTTP ${res.status}`);
    return { type: "mem", data: new Uint8Array(await res.arrayBuffer()) };
  }
  return href; // file path (Node) or same-origin relative URL (browser, handled by snarkjs)
}

function randomField(): bigint {
  return BigInt("0x" + Array.from(crypto.getRandomValues(new Uint8Array(31)), (b) => b.toString(16).padStart(2, "0")).join(""));
}

/**
 * Prove knowledge of the answer for a claim. Mirrors the app (app/lib/zk.ts): same circuit inputs
 * (answer, salt, playerSecret, chestId, recipient) and the same public signal order.
 */
export async function proveClaim(input: ProveClaimInput): Promise<ProveClaimResult> {
  const kdf = parseKdf(input.kdf); // unknown tag: throw before doing any work
  const salt = BigInt(input.salt);
  const groupId = BigInt(input.groupId);
  const playerSecret = input.playerSecret !== undefined ? BigInt(input.playerSecret) : randomField();
  const answer = await deriveAnswerField(normalizeAnswer(input.answer), salt, kdf);
  const recipient = BigInt(recipientField(input.recipient).decimal);

  const [wasm, zkey] = await Promise.all([loadAsset(input.wasm), loadAsset(input.zkey)]);
  try {
    const { proof, publicSignals } = await snarkjs.groth16.fullProve(
      {
        answer: answer.toString(),
        salt: salt.toString(),
        playerSecret: playerSecret.toString(),
        chestId: groupId.toString(),
        recipient: recipient.toString(),
      },
      wasm as never,
      zkey as never,
    );
    const hex = snarkToContractProof(proof);
    const nullifier = await poseidon2(playerSecret, groupId);
    const fingerprint = await poseidon2(answer, salt);
    return {
      proof: { a: hexToBytes(hex.a), b: hexToBytes(hex.b), c: hexToBytes(hex.c) },
      nullifier: hexToBytes(fieldToHex(nullifier)),
      publicSignals: publicSignals as string[],
      fingerprintHex: fieldToHex(fingerprint),
      nullifierHex: fieldToHex(nullifier),
      snarkProof: proof,
    };
  } finally {
    const g = globalThis as { curve_bn128?: { terminate?: () => Promise<void> } };
    const inNode = typeof process !== "undefined" && !!process.versions?.node;
    if (inNode && !input.keepWorkers) await g.curve_bn128?.terminate?.();
  }
}

export { circuitChestId };
