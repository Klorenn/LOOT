import { acceptMessage, createNonce, type ClaimResult } from "./protocol";
import { buildChestUrl, buildClaimUrl, isValidChestRef, normalizeNetwork, normalizeOrigin, type Network } from "./url";

export const POPUP_FEATURES = "popup=yes,width=440,height=720,resizable=yes,scrollbars=yes";

export interface OpenClaimOptions {
  chest: string;
  /** Loot origin. Defaults to https://www.findloot.xyz. */
  origin?: string;
  /** Network the chest lives on. If the browser is set to the other network, the popup asks the player to switch before claiming. */
  network?: Network;
  onResult: (result: ClaimResult) => void;
}

export interface ClaimHandle {
  popup: Window | null;
  /** True if the browser blocked the popup; send the user to `fallbackUrl` instead. */
  blocked: boolean;
  fallbackUrl: string;
  /** Stop listening and close the popup. */
  close: () => void;
}

/**
 * Opens the claim popup. Call it from a user gesture (a click handler) or browsers will block it.
 * Results arrive only through origin + source + nonce checked postMessage.
 */
export function openClaim(opts: OpenClaimOptions): ClaimHandle {
  if (!isValidChestRef(opts.chest)) throw new Error(`Invalid chest ref: ${String(opts.chest)}`);
  const origin = normalizeOrigin(opts.origin);
  const network = normalizeNetwork(opts.network);
  const fallbackUrl = buildChestUrl(origin, opts.chest, network);
  const nonce = createNonce();
  const url = buildClaimUrl(origin, opts.chest, { hostOrigin: window.location.origin, nonce, network });
  // No "noopener": the popup needs window.opener to post the result back.
  const popup = window.open(url, "loot-claim", POPUP_FEATURES);
  if (!popup) return { popup: null, blocked: true, fallbackUrl, close() {} };

  let done = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  const cleanup = () => {
    done = true;
    window.removeEventListener("message", onMessage);
    if (timer) clearInterval(timer);
  };
  const finish = (r: ClaimResult) => {
    if (done) return;
    cleanup();
    opts.onResult(r);
  };
  function onMessage(e: MessageEvent) {
    const r = acceptMessage(e, { origin, source: popup, nonce, chestRef: opts.chest });
    if (r) finish(r);
  }
  window.addEventListener("message", onMessage);
  timer = setInterval(() => {
    if (!popup.closed) return;
    // Give an in-flight result message one tick to land before declaring a cancel.
    setTimeout(
      () => finish({ type: "loot:claim:result", v: 1, nonce, status: "cancelled", chestRef: opts.chest }),
      0,
    );
    clearInterval(timer);
  }, 500);
  return {
    popup,
    blocked: false,
    fallbackUrl,
    close() {
      cleanup();
      try {
        popup.close();
      } catch {
        /* cross-origin close can throw in odd browsers */
      }
    },
  };
}
