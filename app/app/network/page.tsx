import type { Metadata } from "next";
import { KuyfiBadge } from "@/components/kuyfi-badge";
import { PageHeader } from "@/components/page-header";
import { cfg } from "@/lib/cfg";
import { shortAddr } from "@/lib/format";
import { KUYFI_TWINS, MAINNET_RECORD, MAINNET_V2_RECORD, TEST_EVIDENCE, kuyfiTarget } from "@/lib/mainnet-record";
import { networkFacts } from "@/lib/onchain-facts";

export const metadata: Metadata = {
  title: "Network",
  description: "Which Stellar network Loot runs on, the contract addresses, the prize limits and what has been tested.",
};
export const dynamic = "force-dynamic";

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-1 border-b border-[var(--line)] py-3 sm:grid-cols-[220px_1fr] sm:gap-4">
      <dt className="font-mono text-[12px] tracking-[0.06em] text-[var(--dim)] uppercase">{k}</dt>
      <dd className="min-w-0 break-all font-mono text-[13px] text-[var(--text)]">{children}</dd>
    </div>
  );
}

/** Prueba en vivo de que el gemelo de testnet corre el mismo wasm que el contrato de mainnet. */
function TwinLine({ same, twin, wasm }: { same: boolean | null; twin: string; wasm: string | null }) {
  return (
    <span className="mt-2 block text-[12px] text-[var(--dim)]">
      testnet twin {shortAddr(twin, 6)} · wasm {wasm ? `${wasm.slice(0, 8)}…${wasm.slice(-6)}` : "unavailable"} ·{" "}
      {same === true ? <span className="text-[var(--ok)]">identical to the mainnet wasm (checked live)</span> : same === false ? <span className="text-[var(--red)]">DIFFERENT from the mainnet wasm: the scan does not apply</span> : "could not compare right now"}
    </span>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="text-[18px] font-semibold tracking-[-0.01em]">{title}</h2>
      <dl className="mt-3 border-t border-[var(--line)]">{children}</dl>
    </section>
  );
}

export default async function NetworkPage() {
  const c = await cfg();
  const { NETWORK, CONTRACTS, IS_MAINNET, CAPS, REGISTRY_V2, CREATE_VERSION } = c;
  const f = await networkFacts(c);
  const ex = NETWORK.explorerUrl;
  const link = (id: string) => (
    <a href={`${ex}/${id.startsWith("C") ? "contract" : "account"}/${id}`} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-[var(--proof)]">
      {id}
    </a>
  );

  return (
    <main>
      <PageHeader
        tint={IS_MAINNET ? "ok" : "proof"}
        eyebrow={<span>Network · {c.NETWORK_LABEL}</span>}
        title={IS_MAINNET ? "Mainnet, live facts" : "Testnet, live facts"}
        lead={
          IS_MAINNET
            ? "Real funds on Stellar mainnet. Everything below is read live from the network or recorded at deploy time."
            : "Stellar testnet: play money. Use the switch in the top bar to see mainnet."
        }
      />
      <div className="mx-auto max-w-[900px] px-6 pb-20">
        <Section title="Contracts">
          <Row k="Registry">{CONTRACTS.chest ? link(CONTRACTS.chest) : "not configured"}</Row>
          {REGISTRY_V2.chest && (
            <Row k="Registry v2">
              {link(REGISTRY_V2.chest)}
              <span className="mt-1 block text-[12px] text-[var(--dim)]">
                {CREATE_VERSION === 2
                  ? "New chests are created here. Chests in the registry above stay readable and claimable."
                  : "Readable and claimable. New chests are still created in the registry above."}
              </span>
            </Row>
          )}
          <Row k="Verifier">{CONTRACTS.verifier ? link(CONTRACTS.verifier) : "not configured"}</Row>
          {REGISTRY_V2.verifier && (
            <Row k="Verifier v2">
              {link(REGISTRY_V2.verifier)}
              <span className="mt-1 block text-[12px] text-[var(--dim)]">Built from the multi-party ceremony key. Used by registry v2 only.</span>
            </Row>
          )}
          <Row k="Prize token (native XLM SAC)">{link(CONTRACTS.token)}</Row>
          {IS_MAINNET && <Row k="Admin / deployer">{link(MAINNET_RECORD.admin)}</Row>}
          <Row k="Registry wasm (live)">
            {f.wasm.registry ?? "unavailable"}
            {IS_MAINNET && f.wasm.registry && (
              <span className={f.wasm.registry === MAINNET_RECORD.registryWasm ? "text-[var(--ok)]" : "text-[var(--red)]"}>
                {" "}
                · {f.wasm.registry === MAINNET_RECORD.registryWasm ? "matches the deploy record" : "DIFFERS from the deploy record"}
              </span>
            )}
          </Row>
          {REGISTRY_V2.chest && (
            <Row k="Registry v2 wasm (live)">
              {f.wasmV2.registry ?? "unavailable"}
              {IS_MAINNET && f.wasmV2.registry && (
                <span className={f.wasmV2.registry === MAINNET_V2_RECORD.registryWasm ? "text-[var(--ok)]" : "text-[var(--red)]"}>
                  {" "}
                  · {f.wasmV2.registry === MAINNET_V2_RECORD.registryWasm ? "matches the deploy record" : "DIFFERS from the deploy record"}
                </span>
              )}
            </Row>
          )}
          {REGISTRY_V2.verifier && (
            <Row k="Verifier v2 wasm (live)">
              {f.wasmV2.verifier ?? "unavailable"}
              {IS_MAINNET && f.wasmV2.verifier && (
                <span className={f.wasmV2.verifier === MAINNET_V2_RECORD.verifierWasm ? "text-[var(--ok)]" : "text-[var(--red)]"}>
                  {" "}
                  · {f.wasmV2.verifier === MAINNET_V2_RECORD.verifierWasm ? "matches the ceremony build" : "DIFFERS from the ceremony build"}
                </span>
              )}
            </Row>
          )}
          <Row k="Verifier wasm (live)">
            {f.wasm.verifier ?? "unavailable"}
            {IS_MAINNET && f.wasm.verifier && (
              <span className={f.wasm.verifier === MAINNET_RECORD.verifierWasm ? "text-[var(--ok)]" : "text-[var(--red)]"}>
                {" "}
                · {f.wasm.verifier === MAINNET_RECORD.verifierWasm ? "matches the ceremony build" : "DIFFERS from the ceremony build"}
              </span>
            )}
          </Row>
        </Section>

        <Section title="Relayer (pays network fees for passkey accounts and claims)">
          <Row k="Account">{f.relayer.address ? link(f.relayer.address) : "not configured"}</Row>
          <Row k="Balance (live)">{f.relayer.balanceXlm === null ? "unavailable" : `${f.relayer.balanceXlm} XLM`}</Row>
          <Row k="Sponsoring">
            {f.relayer.status === null ? "unknown" : f.relayer.status.sponsoring ? (
              <span className="text-[var(--ok)]">active{f.relayer.status.registrationsLeft !== undefined ? ` · ${f.relayer.status.registrationsLeft} sponsored accounts left` : ""}</span>
            ) : (
              <span className="text-[var(--gold)]">paused{f.relayer.status.notice ? ` · ${f.relayer.status.notice}` : ""}</span>
            )}
          </Row>
        </Section>

        {IS_MAINNET && (
          <Section title="Deployment, registry v1 (2026-10-26)">
            {MAINNET_RECORD.txs.map((t) => (
              <Row key={t.hash} k={t.label}>
                <a href={`${ex}/tx/${t.hash}`} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-[var(--proof)]">
                  {shortAddr(t.hash, 10)}
                </a>
              </Row>
            ))}
          </Section>
        )}

        <Section title="Trusted setup">
          {IS_MAINNET ? (
            <>
              {REGISTRY_V2.chest && (
                <>
                  <Row k="Ceremony (registry v2)">
                    Multi-party: {MAINNET_V2_RECORD.ceremony.contributors} contributors + a beacon from drand round 6691286 and Stellar ledger {MAINNET_V2_RECORD.ceremony.beaconLedger}
                  </Row>
                  <Row k="Transcript (registry v2)">
                    <a href={MAINNET_V2_RECORD.ceremony.transcriptUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-[var(--proof)]">
                      circuits/ceremony/multiparty-2026-12/TRANSCRIPT.md
                    </a>
                  </Row>
                  <Row k="Proving key (registry v2)">sha256 {MAINNET_V2_RECORD.zkeySha256}</Row>
                  <Row k="Verifying key fingerprint (v2)">{MAINNET_V2_RECORD.vkFingerprint}</Row>
                </>
              )}
              <Row k="Ceremony (registry v1)">1 contributor + a Stellar ledger beacon (ledger {MAINNET_RECORD.ceremony.beaconLedger}, not pre-announced)</Row>
              <Row k="Transcript (registry v1)">
                <a href={MAINNET_RECORD.ceremony.transcriptUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-[var(--proof)]">
                  circuits/ceremony/release-2026-10-26/TRANSCRIPT.md
                </a>
              </Row>
            </>
          ) : (
            <Row k="Testnet setup">Single-party setup. Fine for testing, never for real funds.</Row>
          )}
        </Section>

        <Section title="Tests and evidence">
          <Row k="Registry unit tests">{TEST_EVIDENCE.registryCargoTests} cargo tests pass (contracts/chest)</Row>
          <Row k="Verifier unit tests">
            {TEST_EVIDENCE.verifierCargoTests} cargo tests pass, including a real proof verified against the ceremony keys (contracts/verifier-mainnet)
          </Row>
          <Row k="Testnet end-to-end">
            Real claim with the ceremony keys, and the same proof with the recipient swapped is rejected with InvalidProof.{" "}
            <a href={`${TEST_EVIDENCE.testnetExplorer}/tx/${TEST_EVIDENCE.e2eClaimTx}`} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-[var(--proof)]">
              claim tx {shortAddr(TEST_EVIDENCE.e2eClaimTx, 10)}
            </a>
          </Row>
          {IS_MAINNET && (
            <Row k="Mainnet deploy check">init by the admin account, a second init is rejected, the verifier carries the ceremony keys (scripts/mainnet/verify-registry.mjs)</Row>
          )}
        </Section>

        <Section title="Security scan (Kuyfi)">
          {IS_MAINNET ? (
            <>
              <Row k="Registry">
                <KuyfiBadge {...kuyfiTarget(CONTRACTS.chest)} />
                <TwinLine same={f.twins.registry.same} twin={KUYFI_TWINS.registry} wasm={f.twins.registry.wasm} />
              </Row>
              <Row k="Verifier">
                <KuyfiBadge {...kuyfiTarget(CONTRACTS.verifier)} />
                <TwinLine same={f.twins.verifier.same} twin={KUYFI_TWINS.verifier} wasm={f.twins.verifier.wasm} />
              </Row>
              <Row k="Result">
                {f.twins.registry.same === true && f.twins.verifier.same === true
                  ? "Kuyfi black-box scan of the identical bytecode on testnet: 0 findings (registry + verifier). Read-only OSINT of both mainnet contracts is in the repo reports."
                  : "The scan result applies only while the testnet twins run the identical bytecode; that comparison did not confirm right now (see above)."}
              </Row>
            </>
          ) : (
            <>
              <Row k="Registry"><KuyfiBadge contractId={CONTRACTS.chest} /></Row>
              <Row k="Verifier"><KuyfiBadge contractId={CONTRACTS.verifier} /></Row>
            </>
          )}
          <Row k="Caveat">
            Fuzzing covers externally reachable inputs; it does not exercise successful claim paths or the Groth16 math. Those are covered by the unit tests and the testnet end-to-end claim above. This is not a formal audit.
          </Row>
        </Section>

        {IS_MAINNET && (
          <Section title="Limits">
            <Row k="Prize per claim">at most {CAPS.maxPrizePerPlaceXlm} XLM</Row>
            <Row k="Total per chest">at most {CAPS.maxTotalPrizeXlm} XLM</Row>
            <Row k="Expiry">at most 30 days (required; no open-ended chests)</Row>
            <Row k="Passkey accounts sponsored">max 60 in total; paused if the relayer drops below 3 XLM</Row>
            <Row k="Who can create chests">approved creators only</Row>
          </Section>
        )}
      </div>
    </main>
  );
}
