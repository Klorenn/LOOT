import { mount, type Theme } from "./card";
import { isValidChestRef, normalizeOrigin } from "./url";

export interface TargetConfig {
  chest: string;
  origin?: string;
  theme?: Theme;
}
export interface Target {
  el: Element;
  cfg: TargetConfig;
}

const MOUNTED = "data-loot-mounted";

function read(el: Element, chest: string | null): TargetConfig | null {
  if (!isValidChestRef(chest)) return null;
  const cfg: TargetConfig = { chest };
  let rawOrigin = el.getAttribute("data-origin") ?? undefined;
  // A script tag defaults to the origin it was loaded from, so the popup matches the bundle.
  if (!rawOrigin && el instanceof HTMLScriptElement && el.src) rawOrigin = el.src;
  if (rawOrigin) {
    try {
      cfg.origin = normalizeOrigin(rawOrigin);
    } catch {
      /* unusable origin: fall back to the default */
    }
  }
  const t = el.getAttribute("data-theme");
  if (t === "dark" || t === "light") cfg.theme = t;
  return cfg;
}

/** Finds `script[data-chest]` and `[data-loot-chest]` elements that are not mounted yet. */
export function findTargets(root: ParentNode = document): Target[] {
  const out: Target[] = [];
  for (const el of Array.from(root.querySelectorAll(`script[data-chest]:not([${MOUNTED}])`))) {
    const cfg = read(el, el.getAttribute("data-chest"));
    if (cfg) out.push({ el, cfg });
  }
  for (const el of Array.from(root.querySelectorAll(`[data-loot-chest]:not([${MOUNTED}])`))) {
    const cfg = read(el, el.getAttribute("data-loot-chest"));
    if (cfg) out.push({ el, cfg });
  }
  return out;
}

/** Mounts every target once. Safe to call repeatedly. */
export function autoMount(root: ParentNode = document): void {
  for (const { el, cfg } of findTargets(root)) {
    el.setAttribute(MOUNTED, "");
    mount(el, cfg);
  }
}
