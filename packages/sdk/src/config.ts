/** Network configuration for Loot (registry v2). */
export type NetworkName = "testnet" | "mainnet";

export type NetworkConfig = {
  readonly name: NetworkName;
  readonly passphrase: string;
  readonly rpcUrl: string;
  readonly horizonUrl: string;
  /** Registry v2 contract id, or null until it is deployed on that network. */
  readonly registryV2: string | null;
  /** Groth16 verifier contract id the registry calls, or null until deployed. */
  readonly verifier: string | null;
  /** Native XLM Stellar Asset Contract (the only token the registry pays). */
  readonly xlm: string;
  readonly friendbotUrl?: string;
};

export const networks = {
  testnet: {
    name: "testnet",
    passphrase: "Test SDF Network ; September 2015",
    rpcUrl: "https://soroban-testnet.stellar.org",
    horizonUrl: "https://horizon-testnet.stellar.org",
    registryV2: "CDCUQY2EI3D64YNMHULCIEQE2P4KOCZ2ZTQALZB3GZYPBY5JNQ7WDPMI",
    verifier: "CCFHJHU2DSVEYXRH7JE457654JB7N2RKDG5A5HJCKT42PZS3ZMMIZPTV",
    xlm: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    friendbotUrl: "https://friendbot.stellar.org",
  },
  mainnet: {
    name: "mainnet",
    passphrase: "Public Global Stellar Network ; September 2015",
    rpcUrl: "https://mainnet.sorobanrpc.com",
    horizonUrl: "https://horizon.stellar.org",
    registryV2: null,
    verifier: null,
    xlm: "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA",
  },
} as const satisfies Record<NetworkName, NetworkConfig>;

/**
 * The original testnet registry (v1) from SDK 0.1.x. Kept for reference only: the SDK no longer talks to it
 * (no group_id, no recipient auth, SHA-256 answers). New code uses `networks.testnet`.
 */
export const LEGACY_V1 = {
  passphrase: "Test SDF Network ; September 2015",
  rpcUrl: "https://soroban-testnet.stellar.org",
  horizonUrl: "https://horizon-testnet.stellar.org",
  registry: "CCOIK76OU7VHRK5PCE3RKQUDO6C6I7YMBHM3G24FVMZJ2I2ZESBGPHYZ",
  verifier: "CCUF6M5Y6B6VR5HB72M7VFBHLC7ILBBKAGF6TI76PZ5YUOI6Q72HXTIE",
  xlm: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
} as const;

export function resolveNetwork(n: NetworkName | NetworkConfig): NetworkConfig {
  if (typeof n !== "string") return n;
  const cfg = (networks as Record<string, NetworkConfig>)[n];
  if (!cfg) throw new Error(`Unknown network "${n}" (expected "testnet" or "mainnet")`);
  return cfg;
}

/** Throws a clear error when the network has no registry/verifier yet (mainnet today). */
export function requireMainnetDeployment(
  n: NetworkConfig,
): NetworkConfig & { registryV2: string; verifier: string } {
  if (!n.registryV2 || !n.verifier) {
    throw new Error(
      `Loot registry v2 is not deployed on ${n.name} yet (registryV2/verifier are null). Use "testnet" or pass your own config with a registry id.`,
    );
  }
  return n as NetworkConfig & { registryV2: string; verifier: string };
}
