/** Stellar testnet defaults for ChestZK. */
export const NETWORK = {
  name: "TESTNET",
  passphrase: "Test SDF Network ; September 2015",
  rpcUrl: "https://soroban-testnet.stellar.org",
  horizonUrl: "https://horizon-testnet.stellar.org",
  friendbotUrl: "https://friendbot.stellar.org",
} as const;

/** Mirrors deployments/factory-testnet.json. */
export const CONTRACTS = {
  /** ChestFactory: one Chest contract per chest. */
  factory: "CBLPZMXOGB2AAXQ6WCEEQVNMOE3P3UC66B6Z6LKGXFPROVLGDSTVN3EU",
  /** Chest wasm hash the factory deploys for new chests. */
  chestWasmHash: "dbf124e8ae1f0dac79574d04b657f4c1ca903c4151b49fb3c76c4211e17f68ce",
  /** Groth16 BN254 verifier (unchanged). */
  verifier: "CCUF6M5Y6B6VR5HB72M7VFBHLC7ILBBKAGF6TI76PZ5YUOI6Q72HXTIE",
  /** Native XLM SAC on testnet (prize token). */
  xlm: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  /** PLACEHOLDER testnet identity; the real Tellus/ChestZK treasury must replace it. */
  treasury: "GCTQ4VSCCWCOPBUCZF2RM5S6TFAM3GBXSS3MQG4OAF5PIMQU2GOSM323",
  /** Legacy registry contract (many chests by id). Not used by this SDK. */
  legacyRegistry: "CCOIK76OU7VHRK5PCE3RKQUDO6C6I7YMBHM3G24FVMZJ2I2ZESBGPHYZ",
} as const;

/** Fee defaults (the factory's on-chain config is the source of truth). */
export const FEES = {
  creationFeeXlm: 5,
  dailyFeeBps: 10,
  maxDurationDays: 30,
} as const;

export const STROOPS_PER_XLM = 10_000_000n;

/** 10 XLM per slot in stroops (7 decimals). */
export const DEFAULT_AMOUNT_PER_SLOT_STROOPS = 100_000_000n;

export function xlmToStroops(xlm: number | string): bigint {
  const [i, f = ""] = String(xlm).split(".");
  const frac = (f + "0000000").slice(0, 7);
  return BigInt(i || "0") * STROOPS_PER_XLM + BigInt(frac);
}

export function stroopsToXlm(s: bigint): string {
  const neg = s < 0n;
  const a = neg ? -s : s;
  const i = a / STROOPS_PER_XLM;
  const f = (a % STROOPS_PER_XLM).toString().padStart(7, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${i}${f ? "." + f : ""}`;
}
