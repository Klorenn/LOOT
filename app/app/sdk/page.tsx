import type { Metadata } from "next";
import { CellsCanvas } from "@/components/cells-canvas";
import { Chest } from "@/components/chest";
import { CodeBlock } from "@/components/sdk/code-block";
import { CopyIcon } from "@/components/sdk/copy-icon";
import { IconChest, IconFlag, IconKey } from "@/components/sdk/sdk-icons";

export const metadata: Metadata = {
  title: "SDK",
  description:
    "Create, read and claim puzzle chests on Stellar from TypeScript with @findloot/sdk. Address-bound ZK proofs, verified on Soroban.",
};

const REPO_URL = "https://github.com/Klorenn/LOOT";
const EXAMPLE_URL = `${REPO_URL}/blob/main/examples/node-claim/claim.mjs`;
// Keep in sync with packages/sdk/package.json and packages/widget/package.json.
const SDK_VERSION = "0.2.0";
const WIDGET_VERSION = "0.1.0";
const CLONE = "git clone https://github.com/Klorenn/LOOT.git";

const INSTALL_CODE = `$ ${CLONE}
$ cd your-app
$ npm install ../LOOT/packages/sdk

# widget as a module (optional: the one-line embed needs no install)
$ (cd ../LOOT/packages/widget && npm ci && npm run build)
$ npm install ../LOOT/packages/widget`;

const WIDGET_HTML = `<script
  src="https://www.findloot.xyz/widget/v1.js"
  data-chest="6"
  data-network="testnet"
  async
></script>`;

const WIDGET_LISTEN = `document.addEventListener("loot:result", (e) => {
  const r = e.detail;
  // { type: "loot:claim:result", v: 1, nonce, status, chestRef, txHash?, error? }
  if (r.status === "claimed") console.log("tx", r.txHash);
  if (r.status === "error") console.warn(r.error);
});`;

const WIDGET_MODULE = `import { mount, openClaim } from "@findloot/widget";

mount(document.getElementById("slot")!, {
  chest: "6",
  theme: "dark",
  network: "testnet",
  onResult: (r) => console.log(r.status, r.txHash),
});

// headless: call from a click handler, or the browser blocks the popup
button.onclick = () => {
  const h = openClaim({ chest: "6", onResult: (r) => console.log(r) });
  if (h.blocked) location.href = h.fallbackUrl;
};`;

const NODE_CODE = `import { Keypair } from "@stellar/stellar-sdk";
import { basicNodeSigner } from "@stellar/stellar-sdk/contract";
import {
  ChestError, claimChest, createRegistryClient,
  fingerprintAnswer, networks, randomSalt,
} from "@findloot/sdk";

const net = networks.testnet;
const KDF = "argon2id-v1"; // what new registry v2 chests use
const creator = Keypair.random(); // fund both with friendbot (net.friendbotUrl)
const claimer = Keypair.random();

// 1. create: only Poseidon(answerField, salt) goes on-chain
const salt = randomSalt();
const { fingerprintHex } = await fingerprintAnswer("The Third Door", salt, KDF);
const registry = createRegistryClient({
  network: "testnet",
  publicKey: creator.publicKey(),
  ...basicNodeSigner(creator, net.passphrase),
});
const created = await (
  await registry.create_chest({
    creator: creator.publicKey(),
    fingerprint: Buffer.from(fingerprintHex, "hex"),
    token: net.xlm,
    prize: 10_000_000n, // 1 XLM in stroops
    max_claims: 1,
    deadline: BigInt(Math.floor(Date.now() / 1000) + 24 * 3600),
  })
).signAndSend();
const chestId = created.result.unwrap();

// 2. claim: read, derive, prove, sign the recipient auth entry, submit
try {
  const { hash } = await claimChest({
    network: "testnet",
    chestId,
    answer: "  the third DOOR ", // normalization makes this the same answer
    salt,
    kdf: KDF, // salt + kdf are off-chain chest metadata
    wasm: "./chest.wasm",
    zkey: "./chest_final.zkey",
    recipientKeypair: claimer,
  });
  console.log("claim tx", hash);
} catch (e) {
  if (e instanceof ChestError) console.error(e.name, e.code, e.message);
  else throw e;
}`;

const MIGRATE_BEFORE = `// 0.1.x
import {
  createChestClient, fingerprintAnswer,
  CONTRACTS, DEFAULT_AMOUNT_PER_SLOT_STROOPS,
} from "@findloot/sdk";

const client = createChestClient({ publicKey });
const { fingerprintHex } = await fingerprintAnswer("alexandria", 7n);
await client.create_chest({ token: CONTRACTS.xlm, prize: DEFAULT_AMOUNT_PER_SLOT_STROOPS, /* … */ });`;

const MIGRATE_AFTER = `// 0.2.0
import { createRegistryClient, fingerprintAnswer, networks } from "@findloot/sdk";

const registry = createRegistryClient({ network: "testnet", publicKey });
const { fingerprintHex } = await fingerprintAnswer("alexandria", 7n, "argon2id-v1");
await registry.create_chest({ token: networks.testnet.xlm, prize: 10_000_000n, /* … */ });`;

const USES = [
  {
    icon: <IconChest />,
    title: "Treasure hunts",
    body: "Riddles and puzzle trails with an XLM prize at the end. The first valid proof wins.",
  },
  {
    icon: <IconFlag />,
    title: "CTF and bounty prizes",
    body: "Gate a payout behind a flag. A proof copied from the mempool pays nobody else.",
  },
  {
    icon: <IconKey />,
    title: "Campaign quests",
    body: "Onboarding quests and campaigns with a fixed number of winners, set with max_claims.",
  },
];

type Row = { fn: string; args?: string; ret: string; what: string };
const API: { group: string; note?: string; rows: Row[] }[] = [
  {
    group: "Config",
    rows: [
      {
        fn: "networks",
        ret: "{ testnet, mainnet }",
        what: "NetworkConfig per network: passphrase, rpcUrl, horizonUrl, registryV2, verifier, xlm. Mainnet registryV2 and verifier are null until deployment.",
      },
      {
        fn: "resolveNetwork",
        args: "(n: NetworkName | NetworkConfig)",
        ret: "NetworkConfig",
        what: "Accepts a name or your own config. Throws on an unknown name.",
      },
      {
        fn: "requireMainnetDeployment",
        args: "(n: NetworkConfig)",
        ret: "NetworkConfig & { registryV2: string; verifier: string }",
        what: "Throws a clear error when the network has no registry or verifier yet.",
      },
      {
        fn: "LEGACY_V1",
        ret: "{ passphrase, rpcUrl, horizonUrl, registry, verifier, xlm }",
        what: "The 0.1.x testnet registry ids, for reference only. The SDK no longer talks to v1.",
      },
    ],
  },
  {
    group: "Answer & KDF",
    note: "The circuit only checks Poseidon(answer_field, salt) == fingerprint. How text becomes answer_field depends on the chest's kdf: \"v1\" (or absent) is SHA-256 of the normalized answer, for old chests; \"argon2id-v1\" is argon2id (19 MiB, t=2, p=1, salted with the chest salt), for new registry v2 chests. An unknown kdf tag throws UnknownKdfError: the SDK never hashes with the wrong scheme. A wrong kdf or salt shows up as InvalidProof.",
    rows: [
      {
        fn: "normalizeAnswer",
        args: "(answer: string)",
        ret: "string",
        what: "Canonical form of the answer before hashing.",
      },
      {
        fn: "answerToField",
        args: "(answer: string)",
        ret: "bigint",
        what: "SHA-256 field encoding used by kdf \"v1\" only.",
      },
      {
        fn: "randomSalt",
        args: "()",
        ret: "bigint",
        what: "Fresh chest salt. Store it, with the kdf, in the chest metadata.",
      },
      {
        fn: "deriveAnswerField",
        args: "(normalized: string, salt: bigint, kdf: Kdf)",
        ret: "Promise<bigint>",
        what: "Answer to field element for the given kdf. Throws UnknownKdfError on an unknown tag.",
      },
      {
        fn: "parseKdf",
        args: "(v: unknown)",
        ret: "Kdf",
        what: "undefined, null and \"v1\" give \"v1\"; \"argon2id-v1\" passes; anything else throws UnknownKdfError.",
      },
      {
        fn: "fingerprintAnswer",
        args: "(answer: string, salt: bigint | string, kdf: Kdf = \"v1\")",
        ret: "Promise<{ fingerprintHex: string; normalized: string }>",
        what: "Poseidon(answerField, salt). This is what goes on-chain. Pass \"argon2id-v1\" for new chests.",
      },
      {
        fn: "poseidon2",
        args: "(a: bigint, b: bigint)",
        ret: "Promise<bigint>",
        what: "Two-input Poseidon hash over the BN254 field.",
      },
      {
        fn: "fieldToHex",
        args: "(fe: bigint | string)",
        ret: "string",
        what: "Field element to hex, as stored in the fingerprint.",
      },
    ],
  },
  {
    group: "Proving",
    rows: [
      {
        fn: "proveClaim",
        args: "(input: ProveClaimInput)",
        ret: "Promise<ProveClaimResult>",
        what: "Groth16 proof in the browser or Node (snarkjs). wasm and zkey accept a path, URL or bytes. Returns proof { a, b, c }, nullifier, publicSignals.",
      },
      {
        fn: "snarkToContractProof",
        args: "(proof: Pick<Groth16Proof, \"pi_a\" | \"pi_b\" | \"pi_c\">)",
        ret: "ChestProofHex",
        what: "snarkjs proof to the verifier's wire format (hex).",
      },
      {
        fn: "recipientField",
        args: "(accountId: string)",
        ret: "{ hex: string; decimal: string }",
        what: "The recipient as the circuit public input, same as the contract.",
      },
      {
        fn: "groupIdOf",
        args: "(chest: { id: number; groupId?: number | null })",
        ret: "number",
        what: "Chest.group_id (the set id for set chests). The circuit's chestId input.",
      },
      {
        fn: "circuitChestId",
        args: "(ref: number, groupId: number | bigint | null | undefined)",
        ret: "string | null",
        what: "Decimal circuit chestId. v2 needs the on-chain group_id; null if not read yet.",
      },
      {
        fn: "refOf / splitRef",
        args: "(version: RegistryVersion, id: number) / (ref: number)",
        ret: "number / { version, id }",
        what: "App refs: v1 is the plain id, v2 is V2_REF_OFFSET (1_000_000_000) + id.",
      },
    ],
  },
  {
    group: "Registry client",
    rows: [
      {
        fn: "createRegistryClient",
        args: "(opts: RegistryClientOptions)",
        ret: "RegistryClient",
        what: "Soroban bindings for registry v2. Needs network; pass publicKey and a signer (e.g. basicNodeSigner) to send writes.",
      },
      {
        fn: "registry.create_chest",
        args: "({ creator, fingerprint, token, prize, max_claims, deadline })",
        ret: "Promise<AssembledTransaction<Result<u64>>>",
        what: "Escrow XLM behind a fingerprint. result.unwrap() is the chest id.",
      },
      {
        fn: "registry.create_chest_in_set",
        args: "({ creator, set_id, fingerprint, token, prize, max_claims, deadline })",
        ret: "Promise<AssembledTransaction<Result<u64>>>",
        what: "Same, inside a set you own. Create the set with registry.create_set({ creator }).",
      },
      {
        fn: "registry.get_chest",
        args: "({ chest_id })",
        ret: "Promise<AssembledTransaction<Result<Chest>>>",
        what: "Read claims, closed, creator, deadline, fingerprint, group_id, max_claims, prize, token.",
      },
      {
        fn: "registry.claim",
        args: "({ chest_id, recipient, nullifier, proof })",
        ret: "Promise<AssembledTransaction<Result<void>>>",
        what: "Verify the proof on Soroban, spend the nullifier, pay the recipient.",
      },
      {
        fn: "registry.close_chest",
        args: "({ chest_id })",
        ret: "Promise<AssembledTransaction<Result<i128>>>",
        what: "Creator closes the chest; returns the refunded amount.",
      },
    ],
  },
  {
    group: "Claim",
    rows: [
      {
        fn: "claimChest",
        args: "(i: ClaimChestInput)",
        ret: "Promise<ClaimChestResult>",
        what: "Read, derive, prove, sign the recipient auth entry, submit. Pass feePayer for a relayer. Returns { hash, ledger, chestId, groupId, prove }.",
      },
      {
        fn: "prepareClaimAuth",
        args: "(server: Server, o: TxOpts)",
        ret: "Promise<{ authEntry: string; latestLedger: number; validUntilLedger: number }>",
        what: "Simulate the claim and return the recipient's unsigned auth entry.",
      },
      {
        fn: "signClaimAuthEntry",
        args: "(authEntryXdr: string, signer: Keypair | SigningCallback, validUntilLedger: number, networkPassphrase: string)",
        ret: "Promise<string>",
        what: "Sign the entry with a keypair or a SEP-43 wallet callback.",
      },
      {
        fn: "checkClaimAuthEntry",
        args: "(authEntryXdr: string, o: { contractId, args, currentLedger?, allowUnsigned?, maxExpirationLedger? })",
        ret: "xdr.SorobanAuthorizationEntry",
        what: "Validate an entry before a relayer submits it. Throws if it is not for the recipient.",
      },
      {
        fn: "buildClaimTxWithAuth",
        args: "(server: Server, o: TxOpts & { auth, instructionLeeway? })",
        ret: "Promise<{ tx: Transaction; resourceFee: bigint }>",
        what: "Assemble the fee payer's transaction around a signed auth entry.",
      },
      {
        fn: "sendAndWait",
        args: "(server: Server, tx: Transaction, timeoutMs = 60_000)",
        ret: "Promise<{ hash: string; ledger: number | null; status: string }>",
        what: "Submit and poll. Throws \"TRY_AGAIN_LATER\" so callers can bump the fee.",
      },
      {
        fn: "claimArgsToScVals",
        args: "(a: ClaimArgs)",
        ret: "xdr.ScVal[]",
        what: "claim() arguments as ScVals, for custom transaction building.",
      },
    ],
  },
  {
    group: "Errors",
    rows: [
      {
        fn: "ChestError",
        ret: "class extends Error { code: number | null }",
        what: "Registry failure with a stable name (AlreadyClaimed, SoldOut, InvalidProof, ...) and the contract code.",
      },
      {
        fn: "toChestError",
        args: "(e: unknown)",
        ret: "ChestError",
        what: "Always returns a ChestError, generic if the value is not a contract error.",
      },
      {
        fn: "tryChestError",
        args: "(e: unknown)",
        ret: "ChestError | null",
        what: "null when the value is not a registry error.",
      },
      {
        fn: "contractErrorCode",
        args: "(e: unknown)",
        ret: "number | null",
        what: "Parses Error(Contract, #N) out of a thrown value.",
      },
      {
        fn: "CONTRACT_ERRORS",
        ret: "Record<number, { name: string; message: string }>",
        what: "Code to name and message table. UnknownKdfError is thrown separately for unknown kdf tags.",
      },
    ],
  },
];

const RULES = [
  {
    title: "Funding cap",
    body: "prize x max_claims must be at most 50 XLM (500,000,000 stroops). An overflowing product counts as over the cap. Error FundingCapExceeded (17).",
  },
  {
    title: "Deadline",
    body: "Required: now < deadline <= now + 30 days. 0 (never expires) is not allowed. Error BadDeadline (15).",
  },
  {
    title: "XLM only",
    body: "Any other token is rejected with WrongToken (14). Use networks.testnet.xlm.",
  },
  {
    title: "One claim per address",
    body: "Each recipient can claim once per chest, or once per set. A second attempt fails with AlreadyClaimed (16). The registry cannot stop one person from using several addresses.",
  },
  {
    title: "Recipient authorizes",
    body: "claim calls recipient.require_auth(). The recipient signs a Soroban auth entry for the claim call, so nobody else can claim to that address.",
  },
  {
    title: "Relayer flow",
    body: "The fee payer can be another account. The recipient only signs the auth entry: prepareClaimAuth, signClaimAuthEntry, then the relayer runs checkClaimAuthEntry, buildClaimTxWithAuth and sendAndWait. claimChest does all of it when you pass feePayer.",
  },
];

const BREAKING = [
  "Removed NETWORK, CONTRACTS, DEFAULT_AMOUNT_PER_SLOT_STROOPS, createChestClient and the re-exports of @findloot/chest. The v1 testnet ids remain as LEGACY_V1 for reference only; the SDK no longer talks to registry v1.",
  "networks now means the network configs (it used to be the v1 bindings object). Use networks.testnet.xlm where you used CONTRACTS.xlm.",
  "fingerprintAnswer takes a kdf as a third argument (default \"v1\"). New chests should pass \"argon2id-v1\".",
  "Answers hashed with SHA-256 alone fail on argon2id chests: pass the chest's kdf (and salt) to proveClaim and claimChest.",
  "Proof generation is now exported: proveClaim, snarkToContractProof, claimChest.",
  "The SDK depends on snarkjs, hash-wasm and buffer, and no longer depends on @findloot/chest.",
];

const CONCEPTS = [
  {
    n: "01",
    color: "var(--proof)",
    title: "Proof bound to your address",
    body: "The solver address is a public input of the Groth16 proof. A copied proof cannot pay anyone else.",
  },
  {
    n: "02",
    color: "var(--ok)",
    title: "Nullifier",
    body: "Every claim spends a nullifier stored on-chain, so the same proof can never be replayed.",
  },
  {
    n: "03",
    color: "var(--gold)",
    title: "Soroban verifier",
    body: "The registry calls the verifier contract, which checks the BN254 proof on-chain.",
  },
  {
    n: "04",
    color: "var(--red)",
    title: "Relayer gas",
    body: "Claims can go through a relayer, so new solvers need no XLM for fees.",
  },
];

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <p className="font-mono text-[12px] tracking-[0.08em] text-[var(--dim)] uppercase">
      {children}
    </p>
  );
}

const H2 =
  "mt-4 text-[clamp(32px,4vw,44px)] leading-[1.05] font-semibold tracking-[-0.04em]";
const SECTION = "border-b border-[var(--line)] py-28";
const LINK =
  "focus-landing text-[14px] text-[var(--text)] underline underline-offset-4 hover:text-[var(--proof)]";

function Sub({
  title,
  children,
}: {
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <h3 className="text-[24px] font-semibold tracking-[-0.02em]">{title}</h3>
      {children && (
        <div className="mt-3 text-[15px] leading-[1.6] text-[var(--muted)]">
          {children}
        </div>
      )}
    </div>
  );
}

const CODE_INLINE = "font-mono text-[13px] text-[var(--text)]";
const NOTE =
  "mt-8 border-l-2 border-[var(--gold)] py-1 pl-4 text-[14px] leading-[1.6] text-[var(--muted)]";

export default function SdkPage() {
  return (
    <main>
      {/* Hero */}
      <header className="relative overflow-hidden border-b border-[var(--line)]">
        <CellsCanvas
          cx={0.8}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />
        <div className="relative z-10 mx-auto grid max-w-[1200px] grid-cols-1 items-center gap-12 px-6 py-20 lg:grid-cols-12 lg:py-24">
          <div className="min-w-0 lg:col-span-7">
            <p className="flex flex-wrap items-center gap-x-2 font-mono text-[13px] tracking-[0.04em] text-[var(--dim)]">
              <span className="size-[6px] rounded-full bg-[var(--ok)]" aria-hidden />
              <span>@findloot/sdk {SDK_VERSION}</span>
              <span>@findloot/widget {WIDGET_VERSION}</span>
              <span>MIT</span>
              <span>Stellar testnet</span>
            </p>
            <h1 className="mt-6 text-[clamp(44px,6vw,76px)] leading-[0.975] font-semibold tracking-[-0.045em]">
              Ship puzzle chests
              <br />
              from <span className="text-[var(--proof)]">TypeScript</span>.
            </h1>
            <p className="mt-7 max-w-[34rem] text-[18px] leading-[1.55] text-[var(--muted)]">
              Embed a claim card with one script tag, or create and claim chests
              from Node. Answers stay on the device; proofs are bound to the
              solver&apos;s address and verified on Soroban.
            </p>
            <div className="mt-9 flex h-14 w-full max-w-[520px] items-center justify-between rounded-[12px] border border-[var(--line)] bg-[var(--s1)] pr-2 pl-5">
              <span className="min-w-0 overflow-x-auto font-mono text-[15px] whitespace-nowrap">
                <span className="text-[var(--dim)]">$&nbsp;</span>
                {CLONE}
              </span>
              <CopyIcon value={CLONE} size={40} bordered label="Copy clone command" />
            </div>
            <p className="mt-4 max-w-[34rem] text-[14px] leading-[1.6] text-[var(--muted)]">
              Publishing to npm with the mainnet launch. Until then, install from
              the repo (see Install below).
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2">
              <a href={REPO_URL} className={LINK}>
                GitHub ↗
              </a>
              <a href={EXAMPLE_URL} className={LINK}>
                Full Node example ↗
              </a>
            </div>
          </div>
          <div className="flex justify-center lg:col-span-5 lg:justify-end">
            <Chest open={30} className="w-[240px] lg:w-[340px]" />
          </div>
        </div>
      </header>

      {/* Install */}
      <section aria-labelledby="install-h" className={SECTION}>
        <div className="mx-auto grid max-w-[1200px] grid-cols-1 gap-10 px-6 lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-x-14">
          <div className="min-w-0">
            <Eyebrow>Install</Eyebrow>
            <h2 id="install-h" className={H2}>
              From the repo, for now.
            </h2>
            <p className="mt-4 text-[15px] leading-[1.6] text-[var(--muted)]">
              Publishing to npm with the mainnet launch. The packages live in
              subfolders of a monorepo, so a{" "}
              <code className={CODE_INLINE}>github:</code> install of the repo
              root does not work. Clone it and point npm at the folder; that is
              how{" "}
              <code className={CODE_INLINE}>examples/node-claim</code> depends on
              the SDK (
              <code className={CODE_INLINE}>
                &quot;@findloot/sdk&quot;: &quot;file:../../packages/sdk&quot;
              </code>
              ).
            </p>
            <p className="mt-4 text-[15px] leading-[1.6] text-[var(--muted)]">
              Once published:{" "}
              <code className={CODE_INLINE}>npm i @findloot/sdk @findloot/widget</code>
              . ESM only, Node 20 or newer and modern browsers.
            </p>
          </div>
          <div className="min-w-0">
            <CodeBlock
              code={INSTALL_CODE}
              file="terminal"
              lang="Shell"
              shell
              numbers={false}
              copy={INSTALL_CODE.replace(/^\$ /gm, "")}
            />
          </div>
        </div>
      </section>

      {/* Quickstart: widget */}
      <section aria-labelledby="widget-h" className={SECTION}>
        <div className="mx-auto max-w-[1200px] px-6">
          <Eyebrow>Quickstart · widget</Eyebrow>
          <h2 id="widget-h" className={H2}>
            Embed a chest with one tag.
          </h2>
          <p className="mt-4 max-w-[40rem] text-[17px] leading-[1.55] text-[var(--muted)]">
            No install, no build. The script is served from findloot.xyz; the
            proof, the passkey and the relayer run in a findloot.xyz popup.
          </p>
          <div className="mt-12 grid grid-cols-1 gap-x-10 gap-y-12 lg:grid-cols-2">
            <div className="min-w-0 space-y-5">
              <Sub title="1. Add the script">
                <p>
                  A claim card for chest <code className={CODE_INLINE}>6</code>{" "}
                  appears where the tag is. The player sees the chest, clicks
                  Claim, and a popup on findloot.xyz opens to solve and sign.
                </p>
              </Sub>
              <CodeBlock code={WIDGET_HTML} file="index.html" lang="HTML" numbers={false} />
              <p className="text-[14px] leading-[1.6] text-[var(--muted)]">
                <code className={CODE_INLINE}>data-chest</code> takes the numeric
                id or the code from{" "}
                <code className={CODE_INLINE}>/chest/&lt;code&gt;</code>.{" "}
                <code className={CODE_INLINE}>data-network</code> (
                <code className={CODE_INLINE}>mainnet</code> or{" "}
                <code className={CODE_INLINE}>testnet</code>) goes on the script
                tag: the same id is a different chest on each network, and the
                popup refuses to claim if its network differs.{" "}
                <code className={CODE_INLINE}>data-theme</code> (
                <code className={CODE_INLINE}>dark</code> or{" "}
                <code className={CODE_INLINE}>light</code>) styles the card. You
                can also place a{" "}
                <code className={CODE_INLINE}>
                  &lt;div data-loot-chest=&quot;6&quot;&gt;
                </code>{" "}
                anywhere and keep a single script tag.
              </p>
            </div>
            <div className="min-w-0 space-y-5">
              <Sub title="2. Listen for the result">
                <p>
                  Every result is a bubbling DOM event,{" "}
                  <code className={CODE_INLINE}>loot:result</code>.{" "}
                  <code className={CODE_INLINE}>status</code> is{" "}
                  <code className={CODE_INLINE}>claimed</code>,{" "}
                  <code className={CODE_INLINE}>cancelled</code> (the player
                  closed the popup) or <code className={CODE_INLINE}>error</code>.
                </p>
              </Sub>
              <CodeBlock code={WIDGET_LISTEN} file="listen.js" lang="JavaScript" />
            </div>
          </div>

          <div className="mt-14 grid grid-cols-1 gap-x-10 gap-y-12 lg:grid-cols-2">
            <div className="min-w-0 space-y-5">
              <Sub title="As a module">
                <p>
                  <code className={CODE_INLINE}>mount</code> renders the card;{" "}
                  <code className={CODE_INLINE}>openClaim</code> is headless. If
                  the browser blocks the popup, it returns{" "}
                  <code className={CODE_INLINE}>blocked: true</code> and a{" "}
                  <code className={CODE_INLINE}>fallbackUrl</code>.
                </p>
              </Sub>
              <CodeBlock code={WIDGET_MODULE} file="embed.ts" lang="TypeScript" />
            </div>
            <div className="min-w-0 space-y-5">
              <Sub title="Security">
                <ul className="list-disc space-y-2 pl-5">
                  <li>
                    The claim runs in a popup on findloot.xyz, not in your page.
                    Passkeys are bound to that origin, so the player has the same
                    wallet on every site that embeds Loot.
                  </li>
                  <li>
                    The result comes back over an origin-checked{" "}
                    <code className={CODE_INLINE}>postMessage</code>. The widget
                    accepts it only from the configured Loot origin, from the
                    popup it opened, with the right version, nonce and chest.
                    The popup posts to your exact origin, never{" "}
                    <code className={CODE_INLINE}>*</code>.
                  </li>
                  <li>
                    The host never sees the answer: the message carries only the
                    status, chest ref and tx hash (and a capped error string).
                  </li>
                  <li>
                    The card renders chest text with{" "}
                    <code className={CODE_INLINE}>textContent</code> in a Shadow
                    DOM, so titles are never parsed as HTML.
                  </li>
                  <li>
                    Players should check that the popup address bar shows
                    findloot.xyz before signing. Never set{" "}
                    <code className={CODE_INLINE}>origin</code> from untrusted
                    input.
                  </li>
                </ul>
              </Sub>
            </div>
          </div>
          <p className={NOTE}>
            Private chests that need the <code className={CODE_INLINE}>#s=</code>{" "}
            salt fragment are not supported by the widget. Desktop Chrome and
            Safari and iOS Safari are the targets; Firefox is best-effort.
          </p>
        </div>
      </section>

      {/* Quickstart: Node */}
      <section aria-labelledby="node-h" className={SECTION}>
        <div className="mx-auto max-w-[1200px] px-6">
          <Eyebrow>Quickstart · Node</Eyebrow>
          <h2 id="node-h" className={H2}>
            Create and claim from the SDK.
          </h2>
          <p className="mt-4 max-w-[40rem] text-[17px] leading-[1.55] text-[var(--muted)]">
            Testnet end to end: hash the answer, escrow 1 XLM, then claim with a
            second account. The answer never leaves the process; only the
            fingerprint reaches the ledger.
          </p>
          <div className="mt-12">
            <CodeBlock code={NODE_CODE} file="claim.mjs" lang="TypeScript" />
          </div>
          <div className="mt-6 space-y-3 text-[14px] leading-[1.6] text-[var(--muted)]">
            <p>
              <code className={CODE_INLINE}>wasm</code> and{" "}
              <code className={CODE_INLINE}>zkey</code> are the circuit assets of
              the ceremony: a path, URL or bytes. The{" "}
              <a href={EXAMPLE_URL} className={LINK}>
                full example ↗
              </a>{" "}
              funds both accounts with friendbot and supports a relayer
              (<code className={CODE_INLINE}>RELAYER=1</code>).
            </p>
            <p>
              <code className={CODE_INLINE}>salt</code> and{" "}
              <code className={CODE_INLINE}>kdf</code> are off-chain chest
              metadata. Claimers need both: for chests created in the Loot app
              they come from{" "}
              <code className={CODE_INLINE}>GET /api/chests/&#123;ref&#125;</code>.
            </p>
          </div>
          <p className={NOTE}>
            Mainnet registry v2: coming after the trusted setup ceremony (early
            December); testnet available now. On mainnet{" "}
            <code className={CODE_INLINE}>networks.mainnet.registryV2</code> and{" "}
            <code className={CODE_INLINE}>verifier</code> are{" "}
            <code className={CODE_INLINE}>null</code> and calls that need them
            throw a clear error.
          </p>
        </div>
      </section>

      {/* API reference */}
      <section aria-labelledby="api-h" className={SECTION}>
        <div className="mx-auto max-w-[1200px] px-6">
          <Eyebrow>API reference</Eyebrow>
          <h2 id="api-h" className={H2}>
            Everything in @findloot/sdk {SDK_VERSION}.
          </h2>
          <div className="mt-12 border-t border-[var(--line)]">
            <div
              className="hidden grid-cols-[44fr_24fr_32fr] gap-6 py-3 font-mono text-[11px] tracking-[0.08em] text-[var(--dim)] uppercase lg:grid"
              aria-hidden
            >
              <span>Function</span>
              <span>Returns</span>
              <span>What it does</span>
            </div>
            {API.map((g) => (
              <div key={g.group} role="rowgroup">
                <p className="border-t border-[var(--line)] pt-5 pb-2 font-mono text-[12px] tracking-[0.08em] text-[#8A8CFF] uppercase">
                  {g.group}
                </p>
                {g.note && (
                  <p className="max-w-[56rem] pb-4 text-[14px] leading-[1.6] text-[var(--muted)]">
                    {g.note}
                  </p>
                )}
                {g.rows.map((r) => (
                  <div
                    key={r.fn}
                    className="grid grid-cols-1 gap-x-6 gap-y-2 border-t border-[var(--line)] py-4 lg:grid-cols-[44fr_24fr_32fr]"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-[14px] break-words text-[var(--text)]">
                        {r.fn}
                      </div>
                      {r.args && (
                        <div className="mt-1 font-mono text-[12.5px] leading-[1.5] break-words text-[#6F6A7A]">
                          {r.args}
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 font-mono text-[13px] leading-[1.6] [overflow-wrap:anywhere] text-[#C9CAFF]">
                      {r.ret}
                    </div>
                    <div className="text-[14px] leading-[1.6] text-[var(--muted)]">
                      {r.what}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
          <p className={NOTE}>
            Also exported: <code className={CODE_INLINE}>argon2idAnswerField</code>,{" "}
            <code className={CODE_INLINE}>saltBytes</code>,{" "}
            <code className={CODE_INLINE}>ARGON2ID_V1</code>,{" "}
            <code className={CODE_INLINE}>KDF_ARGON2ID_V1</code>,{" "}
            <code className={CODE_INLINE}>AUTH_VALID_LEDGERS</code>,{" "}
            <code className={CODE_INLINE}>ClaimSimulationError</code>,{" "}
            <code className={CODE_INLINE}>contractCodeFromDiagnostics</code>,{" "}
            <code className={CODE_INLINE}>V2_REF_OFFSET</code>,{" "}
            <code className={CODE_INLINE}>RegistryV2Client</code> and{" "}
            <code className={CODE_INLINE}>RegistryErrors</code>.
          </p>
        </div>
      </section>

      {/* Registry v2 rules */}
      <section aria-labelledby="rules-h" className={SECTION}>
        <div className="mx-auto max-w-[1200px] px-6">
          <Eyebrow>Registry v2</Eyebrow>
          <h2 id="rules-h" className={H2}>
            Rules the contract enforces.
          </h2>
          <div className="mt-12 grid grid-cols-1 gap-px border border-[var(--line)] bg-[var(--line)] md:grid-cols-2 lg:grid-cols-3">
            {RULES.map((r) => (
              <div key={r.title} className="bg-[var(--bg)] p-8">
                <h3 className="text-[18px] font-semibold tracking-[-0.02em]">
                  {r.title}
                </h3>
                <p className="mt-3 text-[14px] leading-[1.6] text-[var(--muted)]">
                  {r.body}
                </p>
              </div>
            ))}
          </div>
          <p className="mt-8 max-w-[56rem] text-[14px] leading-[1.6] text-[var(--muted)]">
            Other contract errors you can meet: ChestNotFound (1), ChestClosed
            (2), ChestExpired (3), SoldOut (4), NullifierUsed (5), InvalidProof
            (6), NotCreator (7), StillActive (8), BadAmounts (9), NotSetOwner
            (12), SetNotFound (13).
          </p>
        </div>
      </section>

      {/* Migrating */}
      <section aria-labelledby="migrate-h" className={SECTION}>
        <div className="mx-auto max-w-[1200px] px-6">
          <Eyebrow>Migrating from 0.1.x</Eyebrow>
          <h2 id="migrate-h" className={H2}>
            What broke in 0.2.0.
          </h2>
          <ul className="mt-8 max-w-[56rem] list-disc space-y-3 pl-5 text-[15px] leading-[1.6] text-[var(--muted)]">
            {BREAKING.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
          <div className="mt-12 grid grid-cols-1 gap-6 lg:grid-cols-2">
            <CodeBlock code={MIGRATE_BEFORE} file="before.ts" numbers={false} size="sm" />
            <CodeBlock code={MIGRATE_AFTER} file="after.ts" numbers={false} size="sm" />
          </div>
        </div>
      </section>

      {/* What you can build */}
      <section aria-labelledby="build-h" className={SECTION}>
        <div className="mx-auto max-w-[1200px] px-6">
          <Eyebrow>Use cases</Eyebrow>
          <h2 id="build-h" className={H2}>
            One primitive, many games.
          </h2>
          <div className="mt-12 grid grid-cols-1 gap-px border border-[var(--line)] bg-[var(--line)] md:grid-cols-3">
            {USES.map((u) => (
              <div key={u.title} className="bg-[var(--bg)] p-10">
                {u.icon}
                <h3 className="mt-6 text-[20px] font-semibold tracking-[-0.02em]">
                  {u.title}
                </h3>
                <p className="mt-3 text-[15px] leading-[1.55] text-[var(--muted)]">
                  {u.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Concepts */}
      <section aria-labelledby="concepts-h" className="py-28">
        <div className="mx-auto max-w-[1200px] px-6">
          <Eyebrow>Concepts</Eyebrow>
          <h2 id="concepts-h" className={H2}>
            Why bots can&apos;t steal the prize.
          </h2>
          <div className="mt-12 grid grid-cols-1 gap-px border border-[var(--line)] bg-[var(--line)] md:grid-cols-2">
            {CONCEPTS.map((c) => (
              <div key={c.n} className="bg-[var(--bg)] p-10">
                <span className="font-mono text-[13px]" style={{ color: c.color }}>
                  {c.n}
                </span>
                <h3 className="mt-4 text-[20px] font-semibold tracking-[-0.02em]">
                  {c.title}
                </h3>
                <p className="mt-3 text-[15px] leading-[1.55] text-[var(--muted)]">
                  {c.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
