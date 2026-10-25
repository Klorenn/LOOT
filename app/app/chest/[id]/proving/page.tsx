"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChestVisual } from "@/components/chest-visual";
import { DEMO_CHEST } from "@/lib/config";
import { recipientField } from "@/lib/recipient";
import { proveChest } from "@/lib/zk";
import { ensureTrustline } from "@/lib/trust";
import { loadPlayer } from "@/lib/wallet";
import { addressField, normalizeAnswer } from "@chestzk/sdk";
import { isChestAddress } from "@/lib/factory-config";

type Step = "calc" | "prove" | "send" | "done" | "error";

/** Contract enum (contracts/chest/src/lib.rs): 1 NotFound, 2 Closed, 3 Expired, 4 SoldOut, 5 NullifierUsed, 6 InvalidProof. */
function classifyClaimError(raw: string): string {
  const n = raw.match(/Error\(Contract,\s*#(\d+)\)/)?.[1];
  if (n === "5" || /NullifierUsed/i.test(raw)) return "claimed";
  if (n === "6" || /InvalidProof/i.test(raw)) return "wrong";
  if (n === "4" || /SoldOut/i.test(raw)) return "soldout";
  if (n === "1" || n === "2" || n === "3" || /ChestNotFound|ChestClosed|ChestExpired/i.test(raw))
    return "closed";
  return "generic";
}

function goError(
  router: ReturnType<typeof useRouter>,
  id: string,
  raw: string,
) {
  router.replace(
    `/chest/${id}/error?code=${classifyClaimError(raw)}&detail=${encodeURIComponent(raw.slice(0, 400))}`,
  );
}

export default function ProvingPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [step, setStep] = useState<Step>("calc");
  const [detail, setDetail] = useState("Calculando huella…");
  const [timings, setTimings] = useState({ calc: 0, prove: 0 });
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;

    (async () => {
      try {
        const player = loadPlayer();
        if (!player) {
          router.replace(`/enter?next=/chest/${id}`);
          return;
        }
        const rawAnswer = sessionStorage.getItem(`chestzk.answer.${id}`);
        // same normalization as chest creation (SDK): trim, lowercase, strip accents/spaces
        const answer = rawAnswer ? normalizeAnswer(rawAnswer) : rawAnswer;
        const factoryChest = isChestAddress(id);
        let salt = sessionStorage.getItem(`chestzk.salt.${id}`);
        if (!answer) {
          router.replace(`/chest/${id}`);
          return;
        }
        if (!salt) {
          const metaRes = await fetch(`/api/chests/${id}`);
          if (metaRes.status === 404) {
            router.replace(`/chest/${id}/error?code=notfound`);
            return;
          }
          if (!metaRes.ok) throw new Error(`HTTP ${metaRes.status} al leer el cofre`);
          const meta = await metaRes.json();
          salt = meta.salt || DEMO_CHEST.salt;
        }

        if (player.kind === "classic" && player.secretKey) {
          setDetail("Verificando trustline USDC…");
          await ensureTrustline(player.secretKey);
        }

        const { decimal: recipient } = recipientField(player.publicKey);
        setStep("calc");
        setDetail("Poseidon(respuesta, sal)…");

        setStep("prove");
        setDetail("Generando prueba Groth16…");
        const result = await proveChest({
          answer,
          salt: salt!,
          playerSecret: player.playerSecret,
          chestId: factoryChest ? addressField(id).decimal : String(id),
          recipientField: recipient,
        });
        setTimings({
          calc: Math.round(result.timings.calcMs),
          prove: Math.round(result.timings.proveMs),
        });

        setStep("send");
        setDetail("Enviando a Stellar…");
        const res = await fetch("/api/claim", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(factoryChest ? { chestAddress: id } : { chestId: Number(id) }),
            recipient: player.publicKey,
            nullifierHex: result.nullifierHex,
            proof: result.proof,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          goError(router, id, String(data.error || `HTTP ${res.status}`));
          return;
        }

        setStep("done");
        sessionStorage.setItem(
          `chestzk.claim.${id}`,
          JSON.stringify({ hash: data.hash, explorer: data.explorer }),
        );
        router.replace(`/chest/${id}/claimed`);
      } catch (e) {
        goError(router, id, e instanceof Error ? e.message : String(e));
      }
    })();
  }, [id, router]);

  const steps: { key: Step; label: string }[] = [
    { key: "calc", label: "Calcular" },
    { key: "prove", label: "Probar" },
    { key: "send", label: "Enviar" },
  ];
  const order: Step[] = ["calc", "prove", "send", "done"];
  const idx = order.indexOf(step === "error" ? "send" : step);

  return (
    <main className="mx-auto flex min-h-[80vh] w-full max-w-md flex-col items-center justify-center gap-8 px-6">
      <ChestVisual size="sm" />

      <div
        className={`size-16 rounded-full border-2 border-primary ${
          step !== "done" && step !== "error" ? "chestzk-spin" : ""
        }`}
        aria-hidden
      />

      <ol className="flex w-full justify-between font-mono text-xs tracking-[0.04em]">
        {steps.map((s, i) => (
          <li
            key={s.key}
            className={i <= idx ? "text-primary" : "text-muted-foreground"}
          >
            {i + 1}. {s.label}
            {s.key === "calc" && timings.calc > 0 ? ` ${timings.calc}ms` : ""}
            {s.key === "prove" && timings.prove > 0 ? ` ${timings.prove}ms` : ""}
          </li>
        ))}
      </ol>

      <p className="text-center text-sm text-muted-foreground">{detail}</p>

      {step === "error" && (
        <button
          type="button"
          className="text-sm text-primary underline"
          onClick={() => router.push(`/chest/${id}`)}
        >
          Volver a intentar
        </button>
      )}

    </main>
  );
}
