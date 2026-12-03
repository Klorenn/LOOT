/**
 * Registro estático del despliegue de mainnet (espejo de deployments/registry-mainnet.json + docs/MAINNET-REGISTRY.md).
 * Los ids VIVOS salen de la config (MAINNET_*); esto es lo que no se lee de la cadena: admin, txs, hashes esperados, ceremonia.
 */
export const MAINNET_RECORD = {
  admin: "GBLCVZXOJR36M5YC2EX2JU5XDPKA5PVUOJFRMPXPOIRXIQS3NDSB3SP6",
  relayer: "GBAYZE36B7N2JDHQXTCFB2ZZTGIQBNBLL5O7NACID5HPZLEIJW5KGNYW",
  registryWasm: "ddf6ce56a88681e821eeb1d7ae410687b89996a93ff7f1c266fe74a0b631b967",
  verifierWasm: "8df17eda8f2f901a9636804e0e173586723420d38af6407974218b53f98905b5",
  txs: [
    { label: "Verifier upload", hash: "2e8ffc74c2101bf696e15fe29a22afb82fd7b377ed5f4d108834a71f6e065434" },
    { label: "Verifier deploy", hash: "b9d8730cf0427a65834f1036490c89a114fb6c79ce68eaa7925513de581114a6" },
    { label: "Registry upload", hash: "60ec5c4515e8aaca528f6998d79252531b4f180fcf89d6555e4ae35b2e1d08fc" },
    { label: "Registry deploy", hash: "efa584ab7fa43fa5aea20fb1f45ecd71515a56a9faa3bbbcafad0536cf55beba" },
    { label: "init(admin, verifier)", hash: "24a48a856de1a53d6df808ce022f3403a9faccd28af32bc918d6eadea6d7cab8" },
  ],
  ceremony: {
    contributors: 1,
    beaconLedger: 65137885,
    transcriptUrl: "https://github.com/Klorenn/LOOT/blob/main/circuits/ceremony/release-2026-10-26/TRANSCRIPT.md",
  },
} as const;

/**
 * Registry v2 en mainnet (espejo de deployments/registry-v2-mainnet.json y deployments/verifier-mainnet.json): verificador
 * construido con la zkey de la ceremonia multiparte (circuits/ceremony/multiparty-2026-12). El v1 de arriba sigue
 * vivo con su zkey original. Los ids VIVOS salen de MAINNET_REGISTRY_V2_ID / MAINNET_VERIFIER_V2_ID; /network
 * compara lo que hay on-chain con estos valores.
 */
export const MAINNET_V2_RECORD = {
  registry: "CDPSTFC4LEYHR2UEPK3APZCJQJNPY6XEPWCWVPKRBYUCNDTUR2G7JETD",
  verifier: "CBYK5HUBYYZ4X7ZK2DPDS3Y7VK2WD7QXM4V7UUJMSHFMFMRFBP7RW6RJ",
  registryWasm: "27e89b64277bd4179af56d69e27a379dfc9433c832f9c476baee49a424e0633c",
  verifierWasm: "ee6eb34a90fd27df4faeb927f1ba497078fb6f7932f29d04fdba9e4eac5afee4",
  vkFingerprint: "79408e0a231b5e2c6c2e82e68ea6007ee33f79a818ab92cca6bda4141e98aa9e",
  zkeySha256: "aae29cb3456d7bd8d723b752e31e978211e67b05383b1805dc9052e20f8b32a0",
  ceremony: {
    contributors: 4,
    beaconLedger: 65785400,
    transcriptUrl: "https://github.com/Klorenn/LOOT/blob/main/circuits/ceremony/multiparty-2026-12/TRANSCRIPT.md",
  },
} as const;

/**
 * Gemelos en testnet con el MISMO bytecode que los de mainnet: Kuyfi (OSINT + Chaos Monkey) corrió ahí.
 * /network comprueba en vivo que el wasm del gemelo sea idéntico al de mainnet antes de afirmarlo.
 */
export const KUYFI_TWINS = {
  registry: "CBUPONATL6LLUAAMUHXTHX5CDN3VJRL3GAPZYMXG53CGJGQ6VS3GC2CR",
  verifier: "CB3MSD3R7ZYP5JCKGDGBXRUXR4JWPFUQWAJ5YQK6OPCEGULQOCL3NUUG",
} as const;

/** Evidencia de pruebas (números reales del repo: cargo test en contracts/chest y contracts/verifier-mainnet). */
export const TEST_EVIDENCE = {
  registryCargoTests: 9,
  verifierCargoTests: 3,
  /** claim real en testnet con las llaves de la ceremonia; con el receptor cambiado la prueba da InvalidProof */
  e2eClaimTx: "dd40ecb041d56347b2471e21b5b0eb5684a6de9edcb8758fb5de366421094497",
  testnetExplorer: "https://stellar.expert/explorer/testnet",
} as const;

/** Registro testnet que escaneó Kuyfi originalmente (reportes en public/security/kuyfi). */
export const KUYFI_SCANNED_TESTNET_REGISTRY = "CCOIK76OU7VHRK5PCE3RKQUDO6C6I7YMBHM3G24FVMZJ2I2ZESBGPHYZ";

/** Contrato de mainnet -> su gemelo escaneado en testnet (mismo bytecode). */
export const KUYFI_TWIN_OF: Record<string, string> = {
  CCMMITTW22KQHEYLZUFXDSWF3JJC36A2KIYQU6T2C6YGDAFXMEIQ64QP: KUYFI_TWINS.registry,
  CALYISOENO2N4575DWF2K2PHB5UAEHCWI5ZJCZXYNHC4OXYHJWVBGZKY: KUYFI_TWINS.verifier,
};

/** Qué reporte Kuyfi mostrar para un contrato: en mainnet, el del gemelo con la etiqueta honesta. */
export function kuyfiTarget(contractId: string): { contractId: string; note?: string } {
  const twin = KUYFI_TWIN_OF[contractId];
  return twin ? { contractId: twin, note: "same bytecode, scanned on testnet" } : { contractId };
}
