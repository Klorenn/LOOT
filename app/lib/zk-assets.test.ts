import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { zkAssets } from "./config";
import { MAINNET_RECORD, MAINNET_V2_RECORD } from "./mainnet-record";

const sha = (rel: string) => createHash("sha256").update(readFileSync(join(process.cwd(), "public", rel))).digest("hex");

describe("zkAssets picks the zkey by network AND registry version", () => {
  it("mainnet v1 keeps the old single-contributor key; mainnet v2 uses the multiparty ceremony key", () => {
    expect(zkAssets(true, 1).zkey).toBe("/zk/mainnet/chest_final.zkey");
    expect(zkAssets(true, 2).zkey).toBe("/zk/mainnet-v2/chest_final.zkey");
  });
  it("testnet is unchanged: v1 original key, v2 the ceremony verifier key", () => {
    expect(zkAssets(false, 1).zkey).toBe("/zk/chest_final.zkey");
    expect(zkAssets(false, 2).zkey).toBe("/zk/mainnet/chest_final.zkey");
  });
  it("uses the multiparty key for a bootstrapped testnet v2 registry", () => {
    expect(zkAssets(false, 2, true).zkey).toBe("/zk/mainnet-v2/chest_final.zkey");
    expect(zkAssets(false, 1, true).zkey).toBe("/zk/chest_final.zkey");
  });
  it("the circuit wasm is the same everywhere", () => {
    for (const [m, v] of [[true, 1], [true, 2], [false, 1], [false, 2]] as const) expect(zkAssets(m, v).wasm).toBe("/zk/chest.wasm");
  });
});

describe("served key files are the ones the verifiers were built from", () => {
  it("mainnet v2 zkey is the multiparty ceremony chest_final.zkey", () => {
    expect(sha("zk/mainnet-v2/chest_final.zkey")).toBe("aae29cb3456d7bd8d723b752e31e978211e67b05383b1805dc9052e20f8b32a0");
    expect(MAINNET_V2_RECORD.zkeySha256).toBe("aae29cb3456d7bd8d723b752e31e978211e67b05383b1805dc9052e20f8b32a0");
  });
  it("mainnet v1 zkey is still the 2026-10 key", () => {
    expect(sha("zk/mainnet/chest_final.zkey").startsWith("5ff4aeb2")).toBe(true);
  });
  it("the v2 verification key served next to it is the ceremony one", () => {
    expect(sha("zk/mainnet-v2/verification_key.json")).toBe("59f9451c9fafef920a324914b42dab8b893bdf9321cf3361823632ee80fa5cc6");
  });
});

describe("mainnet record keeps v1 and adds v2", () => {
  it("v1 record is unchanged", () => {
    expect(MAINNET_RECORD.verifierWasm).toBe("8df17eda8f2f901a9636804e0e173586723420d38af6407974218b53f98905b5");
  });
  it("v2 record carries the live ids, wasm hashes and the multiparty transcript", () => {
    expect(MAINNET_V2_RECORD).toMatchObject({
      registry: "CDPSTFC4LEYHR2UEPK3APZCJQJNPY6XEPWCWVPKRBYUCNDTUR2G7JETD",
      verifier: "CBYK5HUBYYZ4X7ZK2DPDS3Y7VK2WD7QXM4V7UUJMSHFMFMRFBP7RW6RJ",
      registryWasm: "27e89b64277bd4179af56d69e27a379dfc9433c832f9c476baee49a424e0633c",
      verifierWasm: "ee6eb34a90fd27df4faeb927f1ba497078fb6f7932f29d04fdba9e4eac5afee4",
      vkFingerprint: "79408e0a231b5e2c6c2e82e68ea6007ee33f79a818ab92cca6bda4141e98aa9e",
    });
    expect(MAINNET_V2_RECORD.ceremony).toMatchObject({ contributors: 4, beaconLedger: 65785400 });
    expect(MAINNET_V2_RECORD.ceremony.transcriptUrl).toMatch(/multiparty-2026-12\/TRANSCRIPT\.md$/);
  });
});
