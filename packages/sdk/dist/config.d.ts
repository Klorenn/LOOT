/** Stellar testnet defaults for ChestZK. */
export declare const NETWORK: {
    readonly name: "TESTNET";
    readonly passphrase: "Test SDF Network ; September 2015";
    readonly rpcUrl: "https://soroban-testnet.stellar.org";
    readonly horizonUrl: "https://horizon-testnet.stellar.org";
    readonly friendbotUrl: "https://friendbot.stellar.org";
};
/** Mirrors deployments/factory-testnet.json. */
export declare const CONTRACTS: {
    /** ChestFactory: one Chest contract per chest. */
    readonly factory: "CBLPZMXOGB2AAXQ6WCEEQVNMOE3P3UC66B6Z6LKGXFPROVLGDSTVN3EU";
    /** Chest wasm hash the factory deploys for new chests. */
    readonly chestWasmHash: "dbf124e8ae1f0dac79574d04b657f4c1ca903c4151b49fb3c76c4211e17f68ce";
    /** Groth16 BN254 verifier (unchanged). */
    readonly verifier: "CCUF6M5Y6B6VR5HB72M7VFBHLC7ILBBKAGF6TI76PZ5YUOI6Q72HXTIE";
    /** Native XLM SAC on testnet (prize token). */
    readonly xlm: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
    /** PLACEHOLDER testnet identity; the real Tellus/ChestZK treasury must replace it. */
    readonly treasury: "GCTQ4VSCCWCOPBUCZF2RM5S6TFAM3GBXSS3MQG4OAF5PIMQU2GOSM323";
    /** Legacy registry contract (many chests by id). Not used by this SDK. */
    readonly legacyRegistry: "CCOIK76OU7VHRK5PCE3RKQUDO6C6I7YMBHM3G24FVMZJ2I2ZESBGPHYZ";
};
/** Fee defaults (the factory's on-chain config is the source of truth). */
export declare const FEES: {
    readonly creationFeeXlm: 5;
    readonly dailyFeeBps: 10;
    readonly maxDurationDays: 30;
};
export declare const STROOPS_PER_XLM = 10000000n;
/** 10 XLM per slot in stroops (7 decimals). */
export declare const DEFAULT_AMOUNT_PER_SLOT_STROOPS = 100000000n;
export declare function xlmToStroops(xlm: number | string): bigint;
export declare function stroopsToXlm(s: bigint): string;
