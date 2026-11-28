import { describe, expect, it } from "vitest";
import { LEGACY_V1, networks, requireMainnetDeployment, resolveNetwork } from "../src/index.js";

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

  it("mainnet registry and verifier are null until deployment", () => {
    expect(networks.mainnet.passphrase).toBe("Public Global Stellar Network ; September 2015");
    expect(networks.mainnet.registryV2).toBeNull();
    expect(networks.mainnet.verifier).toBeNull();
    expect(networks.mainnet.xlm).toMatch(/^C/);
  });

  it("requireMainnetDeployment throws a clear error", () => {
    expect(() => requireMainnetDeployment(networks.mainnet)).toThrow(/not deployed on mainnet/i);
    expect(requireMainnetDeployment(networks.testnet).registryV2).toBe(networks.testnet.registryV2);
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
