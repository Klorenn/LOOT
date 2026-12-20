"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { CellsCanvas } from "@/components/cells-canvas";
import { LogoChest } from "@/components/logo-chest";
import { StateBlock } from "@/components/state-block";
import { PageHeader } from "@/components/page-header";
import { KV, Mono } from "@/components/kv";
import { StatusLabel } from "@/components/status-label";
import { DifficultyBars } from "@/components/difficulty-bars";
import { ExampleTag } from "@/components/example-tag";
import { InlineAlert } from "@/components/inline-alert";
import { chestPath, encodeChestId } from "@/lib/chest-code";
import { metaStatus } from "@/lib/listing-status";
import { SET_ALREADY_CLAIMED_CODE, type SetRef } from "@/lib/chest-set";
import { DEMO_CHEST, PRIZE, zkAssets } from "@/lib/config";
import { ALREADY_CLAIMED_MSG, circuitChestId, contractErrorMessage, displayId, splitRef } from "@/lib/registry";
import { TrustedSetupNote } from "@/components/network-banner";
import { NetworkBadge } from "@/components/network-switch";
import { getChest } from "@/lib/chests-demo";
import { recipientField } from "@/lib/recipient";
import { useSession } from "@/lib/session";
import { PasskeyUnavailableError } from "@/lib/wallet";
import { QuizForm } from "@/components/quiz-form";
import type { Quiz } from "@/lib/quiz";
import { useNet } from "@/components/network-provider";
import { MAINNET_PASSKEY_NOTE } from "@/lib/passkey-policy";
import { FreighterGlyph } from "@/components/freighter-glyph";
import { FreighterUnavailableError, isPhone } from "@/lib/wallets-kit";
import { Wallet as WalletIcon } from "lucide-react";

type Meta = {
  question: string;
  hint?: string;
  /** ausente en cofres privados: viaja en el #s= del link */
  salt?: string;
  saltRequired?: boolean;
  difficulty?: 1 | 2 | 3 | 4;
  prizeLabel: string;
  fingerprint?: string;
  creator?: string;
  deadline?: number;
  claims?: number;
  maxClaims?: number;
  closed?: boolean;
  /** Cofre cuestionario: preguntas públicas; el secreto se arma con lib/quiz.ts. */
  quiz?: Quiz;
  /** Member of a chest set: one chest per question. */
  set?: SetRef;
  /** Circuit chestId input read from the chain (registry v2: group_id, the set id for set chests). */
  groupId?: number;
  /** Registry the chest lives in (1 = original, 2 = new registry). */
  registryVersion?: 1 | 2;
  /** Answer KDF tag from the metadata (lib/kdf.ts). Absent = v1. */
  kdf?: string;
};

type StepState = "idle" | "run" | "done";

/** Panel 03: qué mostrar cuando algo sale mal (inline, reemplaza el cuerpo del panel). */
type Fail =
  | { kind: "wrong"; quiz?: boolean }
  | { kind: "used" }
  | { kind: "setused" }
  | { kind: "contract"; message: string; already?: boolean }
  | { kind: "soldout" }
  | { kind: "closed" }
  | { kind: "invalid" }
  | { kind: "browser"; detail: string }
  | { kind: "relayer"; detail: string }
  | { kind: "signature"; detail: string }
  | { kind: "example" };

/** Contrato (contracts/chest/src/lib.rs): 1 NotFound, 2 Closed, 3 Expired, 4 SoldOut, 5 NullifierUsed, 6 InvalidProof; v2 adds 12-16. */
function classify(raw: string): Fail {
  const n = raw.match(/Error\(Contract,\s*#(\d+)\)/)?.[1];
  if (n === "16") return { kind: "contract", message: ALREADY_CLAIMED_MSG, already: true };
  if (n === "12" || n === "13" || n === "14" || n === "15") {
    const message = contractErrorMessage(Number(n));
    if (message) return { kind: "contract", message };
  }
  if (n === "5") return { kind: "used" };
  if (n === "4") return { kind: "soldout" };
  if (n === "1" || n === "2" || n === "3") return { kind: "closed" };
  if (n === "6") return { kind: "invalid" };
  return { kind: "relayer", detail: raw.slice(0, 400) };
}

const STEPS = [
  "Load circuit + zkey",
  "Compute witness (answer, address)",
  "Generate Groth16 proof",
  "Submit to Soroban via relayer",
];
/** Registry v2: the last step also asks the wallet to sign the claim (the relayer still pays the fee). */
const STEPS_V2 = [...STEPS.slice(0, 3), "Sign claim in your wallet, relayer submits"];

function expiresIn(deadline?: number) {
  if (!deadline) return null;
  const s = deadline - Math.floor(Date.now() / 1000);
  if (s <= 0) return "expired";
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  return `expires in ${d ? `${d}d ` : ""}${h}h`;
}

export function ChestSolve({
  chestId,
  badge,
  onClaimed,
  lockSalt,
}: {
  chestId: number;
  badge?: React.ReactNode;
  /** Widget popup: called instead of navigating to the claimed page. */
  onClaimed?: (r: { hash?: string }) => void;
  /** Widget popup: read #s= once and ignore later hashchange events. */
  lockSalt?: boolean;
}) {
  const { IS_MAINNET, PASSKEY_ENABLED } = useNet();
  const router = useRouter();
  const catalog = getChest(chestId, IS_MAINNET);

  const { player, connect } = useSession();
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [connectErr, setConnectErr] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [steps, setSteps] = useState<StepState[]>(["idle", "idle", "idle", "idle"]);
  const [running, setRunning] = useState(false);
  const [fail, setFail] = useState<Fail | null>(null);
  // Cofre privado: la sal vive solo en el fragmento de la URL (nunca llega al servidor).
  const [fragSalt, setFragSalt] = useState<string | null>(null);
  useEffect(() => {
    const read = () => {
      const m = window.location.hash.match(/[#&]s=(\d{1,80})(?:&|$)/);
      setFragSalt(m ? m[1] : null);
    };
    read();
    if (lockSalt) return;
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [lockSalt]);

  useEffect(() => {
    if (!Number.isFinite(chestId)) return;
    if (catalog && !catalog.live) {
      setMeta({
        question: catalog.question,
        salt: "7",
        prizeLabel: catalog.reward,
        fingerprint: "0x…example",
      });
      return;
    }
    fetch(`/api/chests/${chestId}`)
      .then(async (r) => {
        if (!r.ok) throw new Error("Chest not found");
        return r.json();
      })
      .then((m) =>
        setMeta({
          question: m.question,
          hint: m.hint,
          salt: m.salt,
          saltRequired: m.saltRequired,
          difficulty: m.difficulty,
          prizeLabel: m.prizeLabel ?? "—",
          fingerprint: m.fingerprintHex,
          creator: m.creator,
          deadline: m.deadline,
          claims: m.claims,
          maxClaims: m.maxClaims,
          closed: m.closed,
          quiz: m.quiz,
          set: m.set,
          groupId: m.groupId,
          registryVersion: m.registryVersion,
          kdf: m.kdf,
        }),
      )
      .catch(() => {
        if (!IS_MAINNET && chestId === DEMO_CHEST.id) {
          setMeta({
            question: DEMO_CHEST.question,
            hint: DEMO_CHEST.hint,
            salt: DEMO_CHEST.salt,
            prizeLabel: "—",
            fingerprint: DEMO_CHEST.fingerprintHex,
          });
        } else setNotFound(true);
      });
  }, [chestId, catalog]);

  const salt = meta?.salt ?? fragSalt ?? undefined;
  const needsInvite = !!meta?.saltRequired && !fragSalt;
  const connected = !!player;
  const canProve = connected && !!meta && !!salt && answer.trim().length > 0 && !running && !needsInvite;

  const status = useMemo(() => {
    if (!meta) return "open" as const;
    if (catalog && !catalog.live) return catalog.status;
    return metaStatus(meta);
  }, [meta, catalog]);

  async function doConnect(method: "passkey" | "wallet" | "freighter" | "demo") {
    setBusy(true);
    setConnectErr(null);
    try {
      await connect(method);
    } catch (e) {
      if ((e as { name?: string })?.name === "WalletPickerClosed") return;
      setConnectErr(
        e instanceof FreighterUnavailableError && isPhone()
          ? "Freighter isn't available in this browser. On your phone, open this site inside the Freighter app's browser."
          : e instanceof PasskeyUnavailableError
          ? "WebAuthn unavailable — connect a Stellar wallet or use a demo wallet."
          : e instanceof Error
            ? e.message
            : (e as { message?: string })?.message || String(e),
      );
    } finally {
      setBusy(false);
    }
  }

  const mark = (i: number, s: StepState) =>
    setSteps((prev) => prev.map((v, j) => (j === i ? s : v)));

  async function prove() {
    if (!canProve || !meta || !player || !salt) return;
    setFail(null);
    if (!catalog?.live && catalog) {
      setFail({ kind: "example" });
      return;
    }
    const benchmark = !IS_MAINNET && new URLSearchParams(window.location.search).has("benchmark");
    const startedAt = performance.now();
    const timings: { name: string; duration: number }[] = [];
    const measure = (phase: string, start: number, end = performance.now()) => {
      if (!benchmark) return;
      const { name, duration } = performance.measure(`loot-claim:${phase}`, { start, end });
      timings.push({ name, duration });
    };
    const secretAnswer = answer;
    setRunning(true);
    setSteps(["idle", "idle", "idle", "idle"]);
    try {
      // Respuesta incorrecta: se detecta antes de probar comparando Poseidon(respuesta, sal)
      // con la huella pública (la respuesta nunca vive en el código ni sale del dispositivo).
      const { normalizeAnswer } = await import("@/lib/answer");
      const { poseidon2, fieldToHex, proveChest } = await import("@/lib/zk");
      const { deriveAnswerField, parseKdf } = await import("@/lib/kdf");
      let kdf: ReturnType<typeof parseKdf>;
      try {
        kdf = parseKdf(meta.kdf);
      } catch (e) {
        setFail({ kind: "relayer", detail: e instanceof Error ? e.message : String(e) });
        return;
      }
      if (meta.fingerprint) {
        const s = BigInt(salt ?? "0");
        const derivationStartedAt = performance.now();
        const field = await deriveAnswerField(normalizeAnswer(secretAnswer), s, kdf);
        measure("answer-derivation", derivationStartedAt);
        const fp = fieldToHex(await poseidon2(field, s));
        if (fp !== meta.fingerprint) {
          setFail({ kind: "wrong", quiz: !!meta.quiz });
          return;
        }
      }

      mark(0, "run");
      const version = meta.registryVersion ?? splitRef(chestId).version;
      const zk = zkAssets(IS_MAINNET, version);
      await Promise.all([fetch(zk.wasm), fetch(zk.zkey)]);
      mark(0, "done");

      // Circuit chestId input: group_id read from the chain (v2: the set id for set chests). v1 has no group_id: it is the chest id.
      const circuitId = circuitChestId(chestId, meta.groupId);
      if (circuitId === null) {
        setFail({ kind: "relayer", detail: "Couldn’t read this chest from the network. Try again in a moment." });
        return;
      }

      const { decimal: recipient } = recipientField(player.publicKey);
      let result;
      try {
        result = await proveChest({
          answer: secretAnswer,
          salt: salt ?? "0",
          playerSecret: player.playerSecret,
          chestId: circuitId,
          registryVersion: version,
          kdf,
          recipientField: recipient,
          onStage: (stage) => {
            if (stage === "witness") mark(1, "run");
            else {
              mark(1, "done");
              mark(2, "run");
            }
          },
        });
      } catch (e) {
        setFail({
          kind: "browser",
          detail: e instanceof Error ? `${e.name}: ${e.message}` : String(e),
        });
        return;
      }
      if (benchmark) {
        const end = performance.now();
        const proofStart = end - result.timings.proveMs;
        measure("witness", proofStart - result.timings.calcMs, proofStart);
        measure("proof", proofStart, end);
      }
      mark(2, "done");

      mark(3, "run");
      const claimBody = {
        chestId,
        recipient: player.publicKey,
        nullifierHex: result.nullifierHex,
        proof: result.proof,
      };
      const post = (body: object) =>
        fetch("/api/claim", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }).catch((e) => {
          throw new Error(`network: ${e instanceof Error ? e.message : String(e)}`);
        });
      let res: Response;
      let submitStartedAt: number;
      if (version === 2) {
        // Registry v2: the claim must be signed by the recipient's wallet (the relayer still pays the fee).
        const prep = await post({ ...claimBody, phase: "prepare" });
        const p = await prep.json().catch(() => ({}));
        if (!prep.ok || !p.authEntry) {
          setFail(classify(String(p.error || `HTTP ${prep.status}`)));
          return;
        }
        let signedAuthEntry: string;
        try {
          const [{ signClaimAuth }, { NETWORK }] = await Promise.all([
            import("@/lib/claim-auth-client"),
            import("@/lib/client-cfg"),
          ]);
          signedAuthEntry = await signClaimAuth(player, p.authEntry, p.validUntilLedger, NETWORK.passphrase);
        } catch (e) {
          setFail({ kind: "signature", detail: e instanceof Error ? e.message : String(e) });
          return;
        }
        submitStartedAt = performance.now();
        res = await post({ ...claimBody, signedAuthEntry });
      } else {
        submitStartedAt = performance.now();
        res = await post(claimBody);
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.code === SET_ALREADY_CLAIMED_CODE) {
          setFail({ kind: "setused" });
          return;
        }
        setFail(classify(String(data.error || `HTTP ${res.status}`)));
        return;
      }
      measure("submit-and-confirm", submitStartedAt);
      measure("solve-to-confirm", startedAt);
      measure("navigation-to-confirm", 0);
      mark(3, "done");
      sessionStorage.setItem(
        `chestzk.${IS_MAINNET ? "mainnet." : ""}claim.${chestId}`,
        JSON.stringify({
          hash: data.hash,
          explorer: data.explorer,
          nullifierHex: result.nullifierHex,
          ledger: data.ledger,
          ...(benchmark ? { benchmark: timings } : {}),
        }),
      );
      // la wallet (si está abierta) refresca saldo e historial
      window.dispatchEvent(new Event("chestzk:claimed"));
      if (onClaimed) onClaimed({ hash: typeof data.hash === "string" ? data.hash : undefined });
      else router.push(`${chestPath(chestId)}/claimed`);
    } catch (e) {
      setFail({
        kind: "relayer",
        detail: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setRunning(false);
    }
  }

  if (notFound) {
    return (
      <main className="mx-auto max-w-[720px] px-6 py-20">
        <InlineAlert
          tone="dim"
          title="Not found"
          body="This chest id is not on the catalogue."
          actions={[
            { href: "/explore", label: "Explore chests", primary: true },
          ]}
        />
      </main>
    );
  }

  const done = steps.filter((s) => s === "done").length;
  const runningIdx = steps.findIndex((s) => s === "run");
  const progress = ((done + (runningIdx >= 0 ? 0.5 : 0)) / 4) * 100;

  const failView = fail && (
    <FailBlock
      fail={fail}
      chestId={chestId}
      onRetry={() => {
        setFail(null);
        setSteps(["idle", "idle", "idle", "idle"]);
      }}
    />
  );

  return (
    <main>
      <PageHeader
        eyebrow={
          <span>
            <Link href="/explore" className="hover:text-[var(--text)]">
              Explore
            </Link>
            {IS_MAINNET && (
              <>
                {" · "}
                <NetworkBadge />
              </>
            )}
          </span>
        }
        // La pregunta es el titular; el número del cofre va debajo, chico.
        title={
          meta ? (
            <span className="block text-[clamp(28px,4.4vw,52px)] leading-[1.12] tracking-[-0.03em]">
              {meta.question}
            </span>
          ) : (
            <span className="block text-[clamp(28px,4.4vw,52px)] leading-[1.12] text-[var(--dim)]">Loading…</span>
          )
        }
        lead={
          <span className="font-mono text-[14px] tracking-[0.06em] text-[var(--dim)]">
            {catalog?.name ? `${catalog.name} · ` : ""}Chest #{String(displayId(chestId)).padStart(4, "0")}
            {!catalog?.live && catalog && (
              <>
                {" · "}
                <ExampleTag />
              </>
            )}
          </span>
        }
      />

      <div className="relative">
        {/* Celdas solo en los 300px de abajo, detrás del contenido */}
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[300px] opacity-70"
          style={{
            WebkitMaskImage: "linear-gradient(to top, #000, transparent)",
            maskImage: "linear-gradient(to top, #000, transparent)",
          }}
        >
          <CellsCanvas cx={0.3} />
        </div>

        <div className="relative z-10 mx-auto grid max-w-[1200px] grid-cols-1 gap-12 px-6 py-12 lg:grid-cols-[1fr_1.15fr] lg:gap-[72px]">
          <div>
            <LogoChest className="w-[200px] lg:w-[240px]" />
            {meta && (
              <div className="mt-10">
                <KV
                  rows={[
                    {
                      label: "Reward",
                      value: meta.prizeLabel,
                      valueClass: "text-[var(--gold)]",
                    },
                    {
                      label: "Difficulty",
                      value: <DifficultyBars level={catalog?.difficulty ?? meta?.difficulty ?? 1} />,
                    },
                    {
                      label: "Status",
                      value: (
                        <span className="inline-flex flex-wrap items-center gap-2">
                          <StatusLabel status={status} />
                          {expiresIn(meta.deadline) && (
                            <span className="text-[var(--dim)]">
                              {expiresIn(meta.deadline)}
                            </span>
                          )}
                        </span>
                      ),
                    },
                    ...(meta.set
                      ? [
                          {
                            label: "Set",
                            value: (
                              <span>
                                <Link
                                  href={`/set/${encodeChestId(meta.set.id)}`}
                                  className="underline underline-offset-2"
                                >
                                  {meta.set.title}
                                </Link>{" "}
                                · question {meta.set.index + 1} of {meta.set.size}
                                <span className="mt-1 block text-[12px] text-[var(--dim)]">
                                  One chest per account in this set.
                                </span>
                              </span>
                            ),
                          },
                        ]
                      : []),
                    ...(meta.maxClaims
                      ? [
                          {
                            label: "Slots",
                            value: `${meta.claims ?? 0} / ${meta.maxClaims} claimed`,
                          },
                        ]
                      : []),
                    ...(meta.creator
                      ? [{ label: "Creator", value: <Mono>{meta.creator}</Mono> }]
                      : []),
                    {
                      label: "Answer hash",
                      value: (
                        <span>
                          poseidon →{" "}
                          <Mono>{meta.fingerprint || DEMO_CHEST.fingerprintHex}</Mono>
                        </span>
                      ),
                    },
                    {
                      label: "Circuit",
                      value: "chest_v1.circom · Groth16 · BN254",
                    },
                  ]}
                />
              </div>
            )}
            <div className="mt-6">{badge}</div>
            <TrustedSetupNote className="mt-4" version={meta?.registryVersion ?? splitRef(chestId).version} />
          </div>

          <div className="flex flex-col gap-4">
            <Panel
              step="01 · Connect"
              right={
                connected ? (
                  <span className="inline-flex items-center gap-2 text-[var(--ok)]">
                    <span className="size-[6px] rounded-full bg-[var(--ok)]" />
                    <Mono>{player!.publicKey}</Mono>
                  </span>
                ) : (
                  <span className="text-[var(--dim)]">not connected</span>
                )
              }
            >
              {connected ? (
                <p className="text-[15px] leading-[1.5] text-[var(--muted)]">
                  Connected. The prize goes to this address.
                </p>
              ) : (
                <>
                  <p className="text-[15px] leading-[1.5] text-[var(--muted)]">
                    The prize goes to the address you connect.
                  </p>
                  <div className="mt-4 flex flex-col gap-3">
                    {PASSKEY_ENABLED && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void doConnect("passkey")}
                        className="btn-landing btn-landing-p w-full disabled:opacity-40"
                      >
                        Continue with passkey
                      </button>
                    )}
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void doConnect("freighter")}
                        className={`btn-landing ${PASSKEY_ENABLED ? "btn-landing-s" : "btn-landing-p"} gap-2 disabled:opacity-40`}
                      >
                        <FreighterGlyph />
                        Freighter
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void doConnect("wallet")}
                        className="btn-landing btn-landing-s gap-2 disabled:opacity-40"
                      >
                        <WalletIcon aria-hidden className="size-[18px]" />
                        Other wallet
                      </button>
                    </div>
                  </div>
                  {!IS_MAINNET && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void doConnect("demo")}
                    className="mt-3 font-mono text-[12px] text-[var(--dim)] underline underline-offset-2 hover:text-[var(--text)]"
                  >
                    or use a throwaway demo wallet
                  </button>
                  )}
                  <p className="mt-3 font-mono text-[12px] text-[var(--dim)]">
                    {!PASSKEY_ENABLED ? MAINNET_PASSKEY_NOTE : `No gas needed: the relayer pays. You need 0 ${PRIZE.code}.`}
                  </p>
                </>
              )}
              {connectErr && (
                <p className="mt-3 text-[13px] text-[var(--red)]" role="alert">
                  {connectErr}
                </p>
              )}
            </Panel>

            <Panel
              step="02 · Your answer"
              right={<span className="text-[var(--dim)]">stays on this device</span>}
            >
              {meta?.quiz ? (
                <>
                  <QuizForm
                    quiz={meta.quiz}
                    disabled={running}
                    onSecret={(s) => {
                      setAnswer(s);
                      if (fail?.kind === "wrong") setFail(null);
                    }}
                    onEdit={() => {
                      if (answer) setAnswer("");
                      if (fail?.kind === "wrong") setFail(null);
                    }}
                  />
                  <p className="mt-3 font-mono text-[12px] text-[var(--dim)]">
                    {answer
                      ? "Answers locked. Generate the proof below."
                      : "Answer every question to open the chest. Your answers stay on this device."}
                  </p>
                </>
              ) : (
                <>
                  <label htmlFor="answer" className="block text-[15px] font-medium">
                    {meta?.hint || "Answer"}
                  </label>
                  <input
                    id="answer"
                    value={answer}
                    disabled={running}
                    onChange={(e) => {
                      setAnswer(e.target.value);
                      if (fail?.kind === "wrong") setFail(null);
                    }}
                    placeholder="type your answer"
                    className="mt-3 h-11 w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3.5 font-mono text-[15px] outline-none placeholder:text-[var(--dim)] focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-[var(--proof)]"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <p className="mt-3 font-mono text-[12px] text-[var(--dim)]">
                    Normalized on this device. Never sent to any server.
                  </p>
                </>
              )}
              {needsInvite && (
                <p className="mt-3 text-[13px] text-[var(--gold)]" role="alert">
                  This chest needs its full invite link. Ask the creator for the link that ends in
                  #s=…; without it nobody can build a proof.
                </p>
              )}
            </Panel>

            <Panel
              step="03 · Prove & claim"
              right={<span className="text-[var(--dim)]">~4 s in browser</span>}
            >
              {failView ?? (
                <>
                  <ol>
                    {((meta?.registryVersion ?? splitRef(chestId).version) === 2 ? STEPS_V2 : STEPS).map((s, i) => (
                      <li
                        key={s}
                        className="grid grid-cols-[28px_1fr_auto] items-center gap-2 border-b border-[var(--line)] py-3 text-[14px]"
                      >
                        <span className="font-mono text-[12px] text-[var(--dim)]">
                          {String.fromCharCode(97 + i)}
                        </span>
                        <span className="text-[var(--text)]">{s}</span>
                        <span
                          className="font-mono text-[12px]"
                          style={{
                            color:
                              steps[i] === "done"
                                ? "var(--ok)"
                                : steps[i] === "run"
                                  ? "var(--proof)"
                                  : "var(--dim)",
                          }}
                        >
                          {steps[i] === "done"
                            ? "done"
                            : steps[i] === "run"
                              ? "running…"
                              : "—"}
                        </span>
                      </li>
                    ))}
                  </ol>
                  <div className="mt-4 h-1 overflow-hidden rounded-sm bg-[var(--line)]">
                    <div
                      className="h-full bg-[var(--proof)] transition-[width] duration-300"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                  <button
                    type="button"
                    disabled={!canProve}
                    onClick={() => void prove()}
                    className="mt-5 inline-flex h-11 w-full items-center justify-center rounded-[10px] bg-[var(--proof)] text-[15px] font-semibold text-[var(--bg)] outline-none transition-opacity focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-[var(--proof)] disabled:opacity-40"
                  >
                    {running ? "Working…" : "Generate proof and claim"}
                  </button>
                  <p className="mt-3 font-mono text-[12px] text-[var(--dim)]">
                    {connected && answer.trim()
                      ? `Proof binds: answer hash + ${player!.publicKey.slice(0, 4)}…${player!.publicKey.slice(-4)} + chest #${String(displayId(meta?.groupId ?? chestId)).padStart(4, "0")}.`
                      : "Connect and enter an answer to continue."}
                  </p>
                </>
              )}
            </Panel>
          </div>
        </div>
      </div>
    </main>
  );
}

function Panel({
  step,
  right,
  children,
}: {
  step: string;
  right: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-[14px] border border-[var(--line)] bg-[var(--s1)]">
      <header className="flex items-center justify-between border-b border-[var(--line)] px-5 py-3">
        <h2 className="font-mono text-[12px] tracking-[0.08em] text-[var(--dim)] uppercase">
          {step}
        </h2>
        <span className="font-mono text-[12px] tracking-[0.06em] uppercase">
          {right}
        </span>
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

function FailBlock({
  fail,
  chestId,
  onRetry,
}: {
  fail: Fail;
  chestId: number;
  onRetry: () => void;
}) {
  const retry = { label: "Try again", onClick: onRetry, primary: true } as const;
  const back = { label: "Back to chests", href: "/explore" } as const;
  switch (fail.kind) {
    case "wrong":
      return (
        <StateBlock
          tone="red"
          label="Wrong answer"
          title={
            fail.quiz
              ? "At least one answer is wrong."
              : "That answer doesn’t open this chest."
          }
          body={
            fail.quiz
              ? "We can’t tell which one: the chest only checks all answers together. Nothing was sent on-chain and no attempt was used."
              : "Its hash doesn’t match this chest’s answer hash. Nothing was sent on-chain and no attempt was used."
          }
          chest="none"
          actions={[retry, back]}
        />
      );
    case "used":
      return (
        <StateBlock
          tone="proof"
          label="Proof already used"
          title="This proof was already spent."
          body="This account’s nullifier is already stored on this chest. Each proof works once and only pays the address it was made for."
          chest="none"
          actions={[
            { href: "/explore", label: "Explore chests", primary: true },
            { href: "/claimed-chests", label: "My claimed chests" },
          ]}
        />
      );
    case "setused":
      return (
        <StateBlock
          tone="proof"
          label="One per account"
          title="This account already claimed from this set."
          body="Each account can claim one chest per set. Nothing was sent for this claim."
          chest="none"
          actions={[
            { href: "/explore", label: "Explore chests", primary: true },
            { href: "/claimed-chests", label: "My claimed chests" },
          ]}
        />
      );
    case "contract":
      return (
        <StateBlock
          tone="proof"
          label={fail.already ? "Already claimed" : "Not accepted"}
          title={fail.message}
          body="Nothing was sent for this claim."
          chest="none"
          actions={[
            { href: "/explore", label: "Explore chests", primary: true },
            { href: "/claimed-chests", label: "My claimed chests" },
          ]}
        />
      );
    case "soldout":
      return (
        <StateBlock
          tone="dim"
          label="Sold out"
          title="Every slot is claimed."
          body="All prizes in this chest have been paid out."
          chest="none"
          actions={[{ href: "/explore", label: "Explore chests", primary: true }]}
        />
      );
    case "closed":
      return (
        <StateBlock
          tone="dim"
          label="Not available"
          title="This chest is closed or expired."
          body="The creator closed it, its deadline passed, or it doesn’t exist on the network."
          chest="none"
          actions={[{ href: "/explore", label: "Explore chests", primary: true }]}
        />
      );
    case "invalid":
      return (
        <StateBlock
          tone="red"
          label="Proof rejected"
          title="The contract rejected the proof."
          body="Soroban could not verify it for your address. Your answer is still only on this device."
          chest="none"
          actions={[retry, back]}
        />
      );
    case "browser":
      return (
        <StateBlock
          tone="red"
          label="Proof failed"
          title="Your browser couldn’t finish the proof."
          body={
            <>
              The proof stopped before anything was sent. Close other tabs and
              retry, or use a desktop browser. Your answer is still only on this
              device.
              <span className="mt-2 block font-mono text-[12px] break-words text-[var(--dim)]">
                {fail.detail.slice(0, 200)}
              </span>
            </>
          }
          chest="none"
          actions={[
            { label: "Retry proof", onClick: onRetry, primary: true },
            {
              label: "Copy error log",
              onClick: () => void navigator.clipboard?.writeText(fail.detail),
            },
          ]}
        />
      );
    case "relayer":
      return (
        <StateBlock
          tone="gold"
          label="Claim not confirmed"
          title="The claim didn’t go through."
          body={
            <>
              The relayer or the network didn’t confirm it. Nothing was spent from
              your account; try again in a moment.
              <span className="mt-2 block font-mono text-[12px] break-words text-[var(--dim)]">
                {fail.detail.slice(0, 200)}
              </span>
            </>
          }
          chest="none"
          actions={[
            { label: "Retry", onClick: onRetry, primary: true },
            { href: chestPath(chestId), label: "Reload chest" },
          ]}
        />
      );
    case "signature":
      return (
        <StateBlock
          tone="gold"
          label="Signature needed"
          title="Your wallet didn’t sign the claim."
          body={
            <>
              This chest pays only when the receiving account signs the claim. The fee is still
              covered for you; the signature only approves sending the prize to this account.
              <span className="mt-2 block font-mono text-[12px] break-words text-[var(--dim)]">
                {fail.detail.slice(0, 200)}
              </span>
            </>
          }
          chest="none"
          actions={[{ label: "Try again", onClick: onRetry, primary: true }]}
        />
      );
    case "example":
      return (
        <StateBlock
          tone="gold"
          label="Example chest"
          title="This row is sample data."
          body="Open the live demo chest to try a real claim."
          chest="none"
          actions={[
            { href: "/explore", label: "Explore chests", primary: true },
          ]}
        />
      );
  }
}
