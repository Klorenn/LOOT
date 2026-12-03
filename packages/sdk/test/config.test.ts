import { describe, expect, it } from "vitest";
import { LEGACY_V1, networks, provingAssets, requireMainnetDeployment, resolveNetwork } from "../src/index.js";

describe("networks", () => {
  it("testnet is fully configured for registry v2", () => {
    const t = networks.testnet;
    expect(t.passphrase).toBe("Test SDF Network ; September 2015");
    expect(t.registryV2).toBe("CDCUQY2EI3D64YNMHULCIEQE2P4KOCZ2ZTQALZB3GZYPBY5JNQ7WDPMI");
    expect(t.verifier).toMatch(/^C[A-Z2-7]{55}$/);
    expect(t.xlm).toBe("CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC");
    expect(t.rpcUrl).toMatch(/^https:/);
    expect(t.horizonUrl).toMatch(/^https:/);
  });

  it("mainnet is configured for registry v2 and its verifier", () => {
    expect(networks.mainnet.passphrase).toBe("Public Global Stellar Network ; September 2015");
    expect(networks.mainnet.registryV2).toBe("CDPSTFC4LEYHR2UEPK3APZCJQJNPY6XEPWCWVPKRBYUCNDTUR2G7JETD");
    expect(networks.mainnet.verifier).toBe("CBYK5HUBYYZ4X7ZK2DPDS3Y7VK2WD7QXM4V7UUJMSHFMFMRFBP7RW6RJ");
    expect(networks.mainnet.xlm).toMatch(/^C/);
  });

  it("requireMainnetDeployment passes configured networks and still guards null configs", () => {
    expect(requireMainnetDeployment(networks.mainnet).registryV2).toBe(networks.mainnet.registryV2);
    expect(requireMainnetDeployment(networks.testnet).registryV2).toBe(networks.testnet.registryV2);
    const custom = { ...networks.mainnet, registryV2: null, verifier: null };
    expect(() => requireMainnetDeployment(custom)).toThrow(/no registry v2 \/ verifier configured for mainnet/i);
  });

  it("provingAssets picks the zkey per network (mainnet = multi-party ceremony key)", () => {
    const m = provingAssets("mainnet");
    expect(m.wasm).toBe("https://www.findloot.xyz/zk/chest.wasm");
    expect(m.zkey).toBe("https://www.findloot.xyz/zk/mainnet-v2/chest_final.zkey");
    expect(m.zkeySha256).toBe("aae29cb3456d7bd8d723b752e31e978211e67b05383b1805dc9052e20f8b32a0");
    const t = provingAssets(networks.testnet);
    expect(t.zkey).toBe("https://www.findloot.xyz/zk/mainnet/chest_final.zkey");
    expect(t.zkeySha256).not.toBe(m.zkeySha256);
    expect(t.wasm).toBe(m.wasm);
  });

  it("resolveNetwork accepts a name or a config and rejects unknown names", () => {
    expect(resolveNetwork("testnet")).toBe(networks.testnet);
    expect(resolveNetwork(networks.mainnet)).toBe(networks.mainnet);
    expect(() => resolveNetwork("devnet" as never)).toThrow(/unknown network/i);
  });

  it("keeps the v1 testnet constants as legacy", () => {
    expect(LEGACY_V1.registry).toBe("CCOIK76OU7VHRK5PCE3RKQUDO6C6I7YMBHM3G24FVMZJ2I2ZESBGPHYZ");
  });
});
