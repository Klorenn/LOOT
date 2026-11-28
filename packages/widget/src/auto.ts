import { mount, type Theme } from "./card";
import { isValidChestRef, normalizeNetwork, normalizeOrigin, type Network } from "./url";

export interface TargetConfig {
  chest: string;
  origin?: string;
  theme?: Theme;
  network?: Network;
}
export interface Target {
  el: Element;
  cfg: TargetConfig;
}

const MOUNTED = "data-loot-mounted";

/**
 * Origin and network come ONLY from a <script> element (author-controlled). Placeholder divs can be
 * produced by sanitized user HTML (data-* survives DOMPurify), so their data-origin/data-network are ignored.
 */
function trusted(script: Element | null | undefined): { origin?: string; network?: Network } {
  const out: { origin?: string; network?: Network } = {};
  if (!script) return out;
  let raw = script.getAttribute("data-origin") ?? undefined;
  if (!raw && script instanceof HTMLScriptElement && script.src) raw = script.src;
  if (raw) {
    try {
      out.origin = normalizeOrigin(raw);
    } catch {
      /* unusable origin: fall back to the default */
    }
  }
  const n = script.getAttribute("data-network");
  if (n !== null) {
    try {
      out.network = normalizeNetwork(n);
    } catch {
      /* ignore */
    }
  }
  return out;
}

function read(el: Element, chest: string | null, trust: { origin?: string; network?: Network }): TargetConfig | null {
  if (!isValidChestRef(chest)) return null;
  const cfg: TargetConfig = { chest };
  if (trust.origin) cfg.origin = trust.origin;
  if (trust.network) cfg.network = trust.network;
  const t = el.getAttribute("data-theme");
  if (t === "dark" || t === "light") cfg.theme = t;
  return cfg;
}

/**
 * Finds `script[data-chest]` and `[data-loot-chest]` elements that are not mounted yet.
 * `loader` is the script that loaded the bundle (document.currentScript); placeholders inherit its origin/network.
 */
export function findTargets(root: ParentNode = document, loader?: Element | null): Target[] {
  const out: Target[] = [];
  for (const el of Array.from(root.querySelectorAll(`script[data-chest]:not([${MOUNTED}])`))) {
    const cfg = read(el, el.getAttribute("data-chest"), trusted(el));
    if (cfg) out.push({ el, cfg });
  }
  const loaderTrust = trusted(loader);
  for (const el of Array.from(root.querySelectorAll(`[data-loot-chest]:not([${MOUNTED}])`))) {
    const cfg = read(el, el.getAttribute("data-loot-chest"), loaderTrust);
    if (cfg) out.push({ el, cfg });
  }
  return out;
}

/** Mounts every target once. Safe to call repeatedly. */
export function autoMount(root: ParentNode = document, loader?: Element | null): void {
  for (const { el, cfg } of findTargets(root, loader)) {
    el.setAttribute(MOUNTED, "");
    mount(el, cfg);
  }
}
