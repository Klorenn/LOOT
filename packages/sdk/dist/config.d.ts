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
export declare const networks: {
    readonly testnet: {
        readonly name: "testnet";
        readonly passphrase: "Test SDF Network ; September 2015";
        readonly rpcUrl: "https://soroban-testnet.stellar.org";
        readonly horizonUrl: "https://horizon-testnet.stellar.org";
        readonly registryV2: "CDCUQY2EI3D64YNMHULCIEQE2P4KOCZ2ZTQALZB3GZYPBY5JNQ7WDPMI";
        readonly verifier: "CCFHJHU2DSVEYXRH7JE457654JB7N2RKDG5A5HJCKT42PZS3ZMMIZPTV";
        readonly xlm: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
        readonly friendbotUrl: "https://friendbot.stellar.org";
    };
    readonly mainnet: {
        readonly name: "mainnet";
        readonly passphrase: "Public Global Stellar Network ; September 2015";
        readonly rpcUrl: "https://mainnet.sorobanrpc.com";
        readonly horizonUrl: "https://horizon.stellar.org";
        readonly registryV2: null;
        readonly verifier: null;
        readonly xlm: "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA";
    };
};
/**
 * The original testnet registry (v1) from SDK 0.1.x. Kept for reference only: the SDK no longer talks to it
 * (no group_id, no recipient auth, SHA-256 answers). New code uses `networks.testnet`.
 */
export declare const LEGACY_V1: {
    readonly passphrase: "Test SDF Network ; September 2015";
    readonly rpcUrl: "https://soroban-testnet.stellar.org";
    readonly horizonUrl: "https://horizon-testnet.stellar.org";
    readonly registry: "CCOIK76OU7VHRK5PCE3RKQUDO6C6I7YMBHM3G24FVMZJ2I2ZESBGPHYZ";
    readonly verifier: "CCUF6M5Y6B6VR5HB72M7VFBHLC7ILBBKAGF6TI76PZ5YUOI6Q72HXTIE";
    readonly xlm: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
};
export declare function resolveNetwork(n: NetworkName | NetworkConfig): NetworkConfig;
/** Throws a clear error when the network has no registry/verifier yet (mainnet today). */
export declare function requireMainnetDeployment(n: NetworkConfig): NetworkConfig & {
    registryV2: string;
    verifier: string;
};
