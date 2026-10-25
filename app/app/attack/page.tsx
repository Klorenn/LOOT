import { KuyfiBadge } from "@/components/kuyfi-badge";
import { notFound } from "next/navigation";
import { IS_MAINNET, KUYFI_CHEST_SCAN, NORMAL_CHEST } from "@/lib/config";
import { AttackClient } from "./attack-client";

export default function AttackPage() {
  if (IS_MAINNET) notFound();
  return (
    <AttackClient
      zkBadge={<KuyfiBadge contractId={KUYFI_CHEST_SCAN} />}
      normalBadge={<KuyfiBadge contractId={NORMAL_CHEST.contract} />}
    />
  );
}
