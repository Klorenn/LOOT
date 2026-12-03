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
        registryV2: "CDPSTFC4LEYHR2UEPK3APZCJQJNPY6XEPWCWVPKRBYUCNDTUR2G7JETD",
        verifier: "CBYK5HUBYYZ4X7ZK2DPDS3Y7VK2WD7QXM4V7UUJMSHFMFMRFBP7RW6RJ",
        xlm: "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA",
    },
};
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
};
export function resolveNetwork(n) {
    if (typeof n !== "string")
        return n;
    const cfg = networks[n];
    if (!cfg)
        throw new Error(`Unknown network "${n}" (expected "testnet" or "mainnet")`);
    return cfg;
}
/** Where the Loot app serves the circuit assets; override per call to self-host. */
const ASSET_BASE = "https://www.findloot.xyz/zk";
/**
 * Default proving assets for a network. The wasm is shared; the zkey is NOT: each verifier embeds the vk of one
 * ceremony, and a proof made with another key fails on-chain (InvalidProof).
 * - mainnet: multi-party ceremony (circuits/ceremony/multiparty-2026-12).
 * - testnet (registry v2): the earlier single-contributor ceremony (circuits/ceremony/release-2026-10-26).
 * Custom configs resolve by `name`.
 */
export function provingAssets(n) {
    const name = typeof n === "string" ? n : n.name;
    if (name === "mainnet") {
        return {
            wasm: `${ASSET_BASE}/chest.wasm`,
            zkey: `${ASSET_BASE}/mainnet-v2/chest_final.zkey`,
            zkeySha256: "aae29cb3456d7bd8d723b752e31e978211e67b05383b1805dc9052e20f8b32a0",
        };
    }
    return {
        wasm: `${ASSET_BASE}/chest.wasm`,
        zkey: `${ASSET_BASE}/mainnet/chest_final.zkey`,
        zkeySha256: "5ff4aeb24038d8e70453479aea8971934bb9fdfbbc549858efdd1d2e6e45db2a",
    };
}
/** Throws a clear error when a config has no registry/verifier (only possible with a custom config). */
export function requireMainnetDeployment(n) {
    if (!n.registryV2 || !n.verifier) {
        throw new Error(`No registry v2 / verifier configured for ${n.name} (registryV2/verifier are null in this config). Use "testnet" or "mainnet", or pass a config with both ids (or a contractId).`);
    }
    return n;
}
