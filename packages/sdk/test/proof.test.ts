import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as snarkjs from "snarkjs";
import { Keypair } from "@stellar/stellar-sdk";
import { poseidon2, proveClaim, recipientField, snarkToContractProof } from "../src/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const CEREMONY = join(here, "../../../circuits/ceremony/release-2026-10-26");
const json = (f: string) => JSON.parse(readFileSync(join(CEREMONY, f), "utf8"));
const proof = json("proof.json");
const publicSignals = json("public.json");

describe("snarkToContractProof", () => {
  it("fixture is a real proof for the ceremony vk", async () => {
    expect(await snarkjs.groth16.verify(json("verification_key.json"), publicSignals, proof)).toBe(true);
  });

  it("encodes a (64B), b (128B, G2 coordinates swapped), c (64B) as big-endian hex", () => {
    const p = snarkToContractProof(proof);
    expect(p.a).toHaveLength(128);
    expect(p.b).toHaveLength(256);
    expect(p.c).toHaveLength(128);
    const h = (s: string) => BigInt(s).toString(16).padStart(64, "0");
    expect(p.a).toBe(h(proof.pi_a[0]) + h(proof.pi_a[1]));
    // G2: imaginary part first (index 1), then real (index 0), for x then y
    expect(p.b.slice(0, 64)).toBe(h(proof.pi_b[0][1]));
    expect(p.b.slice(64, 128)).toBe(h(proof.pi_b[0][0]));
    expect(p.b.slice(128, 192)).toBe(h(proof.pi_b[1][1]));
    expect(p.b.slice(192)).toBe(h(proof.pi_b[1][0]));
    expect(p.c).toBe(h(proof.pi_c[0]) + h(proof.pi_c[1]));
  });

  it("pinned output for the ceremony fixture", () => {
    const p = snarkToContractProof(proof);
    expect(p.a).toBe("22a43919aad41a56dc6964a6ea8cebf1b57c28ef728594489ed978bb16bcbe77277f4110a0be834f42d5999423ba2cbca79f912760c0e7195ec4faa465a95f07");
    expect(p.b).toBe("1c23bd76407ebc71f717b86ebfdeaf8894e8dc083002f82bbdef7daca6efd8781f29a0cd63751b62ed556c6880398ec1f830bb37139f5033fe451913c76e58080e2cb9a9a6c8fe58f81aa03b86d5787192a25c86ddc81d8ae8317951bfec0b6e17951ec4cc2f00c876c447017459681342a35f315756930d2a4ba874cf7c20c9");
    expect(p.c).toBe("1558df05579de73183953f1fbbb2e60d4d31d4c77b8c50665547a967994a8d7108772b917fd796f69f8dfa0584575dbf4b822ee0d9b965a76b6fb70ee9af7363");
  });
});

const zkDir = join(CEREMONY, "app/zk");
const haveZk = existsSync(join(zkDir, "chest.wasm")) && existsSync(join(zkDir, "chest_final.zkey"));

describe.skipIf(!haveZk)("proveClaim (real circuit)", () => {
  const recipient = Keypair.random().publicKey();
  const base = { answer: "8", salt: 7n, kdf: "v1" as const, groupId: 1n, recipient };

  it("proves from file paths and returns contract-ready bytes", async () => {
    const r = await proveClaim({ ...base, wasm: join(zkDir, "chest.wasm"), zkey: join(zkDir, "chest_final.zkey") });
    expect(r.proof.a).toHaveLength(64);
    expect(r.proof.b).toHaveLength(128);
    expect(r.proof.c).toHaveLength(64);
    expect(r.nullifier).toHaveLength(32);
    // public signal order: [fingerprint, nullifier, chestId, recipient]
    expect(r.publicSignals).toHaveLength(4);
    expect(r.publicSignals[2]).toBe("1");
    expect(r.publicSignals[3]).toBe(recipientField(recipient).decimal);
    expect(r.publicSignals[0]).toBe((await poseidon2(8n, 7n)).toString());
    expect(BigInt("0x" + Buffer.from(r.nullifier).toString("hex")).toString()).toBe(r.publicSignals[1]);
    const vkey = json("verification_key.json");
    expect(await snarkjs.groth16.verify(vkey, r.publicSignals, r.snarkProof)).toBe(true);
  });

  it("accepts Uint8Array assets", async () => {
    const r = await proveClaim({
      ...base,
      wasm: new Uint8Array(readFileSync(join(zkDir, "chest.wasm"))),
      zkey: new Uint8Array(readFileSync(join(zkDir, "chest_final.zkey"))),
    });
    expect(r.publicSignals).toHaveLength(4);
  });

  it("rejects an unknown kdf before touching the circuit", async () => {
    await expect(proveClaim({ ...base, kdf: "x" as never, wasm: "w", zkey: "z" })).rejects.toThrow(/answer format/);
  });
});
