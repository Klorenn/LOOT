import { openClaim, type ClaimHandle } from "./popup";
import type { ClaimResult } from "./protocol";
import { deadlineLabel, deriveStatus, type ChestStatus } from "./status";
import { CSS } from "./styles";
import { buildApiUrl, buildChestUrl, isValidChestRef, normalizeNetwork, normalizeOrigin, type Network } from "./url";

export type Theme = "dark" | "light";

export interface MountOptions {
  /** Chest ref (the id used by GET /api/chests/{ref}). */
  chest: string;
  /** Loot origin. Defaults to https://www.findloot.xyz. */
  origin?: string;
  theme?: Theme;
  /** "mainnet" | "testnet". Set it: the same id is a different chest on each network. */
  network?: Network;
  onResult?: (result: ClaimResult) => void;
}

export interface Mounted {
  destroy: () => void;
}

interface ChestData {
  question: string;
  prizeLabel: string;
  claims?: number;
  maxClaims?: number;
  closed?: boolean;
  deadline?: number;
}

const STATUS_TEXT: Record<ChestStatus, string> = {
  open: "Open",
  "claimed-out": "Claimed out",
  expired: "Expired",
  closed: "Closed",
};

/** Builds an element and sets text only via textContent: chest titles are user content. */
function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, string> = {},
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

function parseChest(j: unknown): ChestData | null {
  if (typeof j !== "object" || j === null) return null;
  const o = j as Record<string, unknown>;
  if (typeof o.question !== "string") return null;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  return {
    question: o.question,
    prizeLabel: typeof o.prizeLabel === "string" ? o.prizeLabel : "",
    claims: num(o.claims),
    maxClaims: num(o.maxClaims),
    closed: o.closed === true,
    deadline: num(o.deadline),
  };
}

function attachStyles(root: ShadowRoot) {
  try {
    if (typeof CSSStyleSheet !== "undefined" && "adoptedStyleSheets" in root) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(CSS);
      root.adoptedStyleSheets = [sheet];
      return;
    }
  } catch {
    /* fall through to <style> */
  }
  root.appendChild(h("style", {}, CSS));
}

/** Renders a chest card into `el` (inside a Shadow DOM). */
export function mount(el: Element, opts: MountOptions): Mounted {
  // A <script> cannot host a shadow root: render into a sibling div.
  let host: Element = el;
  if (el instanceof HTMLScriptElement) {
    host = document.createElement("div");
    el.after(host);
  }
  const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  root.replaceChildren();
  attachStyles(root);

  const card = h("div", { class: "card", "data-theme": opts.theme === "light" ? "light" : "dark", role: "group" });
  root.appendChild(card);
  let handle: ClaimHandle | null = null;
  let destroyed = false;

  const note = (text: string, kind = "") => {
    card.querySelector(".note")?.remove();
    const n = h("p", { class: "note", ...(kind ? { "data-k": kind } : {}), role: "status" }, text);
    card.appendChild(n);
    return n;
  };
  const show = (text: string) => {
    card.replaceChildren(h("div", { class: "top" }), h("p", { class: "note" }, text));
    card.querySelector(".top")!.appendChild(h("span", { class: "brand" }, "LOOT"));
  };

  if (!isValidChestRef(opts.chest)) {
    show("Invalid chest reference.");
    return { destroy() {} };
  }
  let origin: string;
  try {
    origin = normalizeOrigin(opts.origin);
  } catch {
    show("Invalid Loot origin.");
    return { destroy() {} };
  }
  let network: Network | undefined;
  try {
    network = normalizeNetwork(opts.network);
  } catch {
    show("Invalid network.");
    return { destroy() {} };
  }
  show("Loading chest…");

  const render = (c: ChestData) => {
    const status = deriveStatus(c, Math.floor(Date.now() / 1000));
    const top = h("div", { class: "top" });
    top.append(h("span", { class: "brand" }, "LOOT"), h("span", { class: "badge", "data-s": status }, STATUS_TEXT[status]));
    const cell = (label: string, value: string) => {
      const d = h("div");
      d.append(h("span", { class: "lbl" }, label), h("span", { class: "val" }, value));
      return d;
    };
    const meta = h("div", { class: "meta" });
    meta.append(
      cell("Prize", c.prizeLabel || "—"),
      cell("Deadline", deadlineLabel(c.deadline, Math.floor(Date.now() / 1000)).replace(/^Ends in /, "")),
      cell("Claims", c.maxClaims ? `${c.claims ?? 0} / ${c.maxClaims}` : "—"),
    );
    const btn = h("button", { type: "button" }, "Claim");
    if (status !== "open") btn.setAttribute("disabled", "");
    btn.addEventListener("click", () => {
      if (btn.hasAttribute("disabled")) return;
      handle?.close();
      handle = openClaim({
        chest: opts.chest,
        origin,
        network,
        onResult: (r) => {
          btn.removeAttribute("disabled");
          if (r.status === "claimed") {
            btn.setAttribute("disabled", "");
            btn.textContent = "Claimed";
            note(r.txHash ? `Claimed. Tx ${r.txHash.slice(0, 8)}…` : "Claimed.", "ok");
          } else if (r.status === "error") note(r.error || "Claim failed.", "err");
          else note("Claim cancelled.");
          host.dispatchEvent(new CustomEvent("loot:result", { detail: r, bubbles: true, composed: true }));
          opts.onResult?.(r);
        },
      });
      if (handle.blocked) {
        const n = note("Your browser blocked the popup. ");
        const a = h("a", { href: handle.fallbackUrl, target: "_blank", rel: "noopener noreferrer" }, "Open the claim page");
        n.appendChild(a);
      } else {
        btn.setAttribute("disabled", "");
        note("Finish the claim in the Loot window.");
      }
    });
    card.replaceChildren(top, h("p", { class: "q" }, c.question), meta, btn);
  };

  fetch(buildApiUrl(origin, opts.chest, network), { credentials: "omit", headers: { accept: "application/json" } })
    .then(async (r) => {
      if (!r.ok) {
        const b = await r.json().catch(() => null);
        if (b && (b as { error?: unknown }).error === "unavailable on this network") throw new Error("unavailable");
        throw new Error(`HTTP ${r.status}`);
      }
      const c = parseChest(await r.json());
      if (!c) throw new Error("bad payload");
      if (!destroyed) render(c);
    })
    .catch((e) => {
      if (destroyed) return;
      if (e instanceof Error && e.message === "unavailable") return show("Unavailable on this network.");
      show("Couldn't load this chest. ");
      const a = h("a", { href: buildChestUrl(origin, opts.chest, network), target: "_blank", rel: "noopener noreferrer" }, "Open it on Loot");
      card.querySelector(".note")!.appendChild(a);
    });

  return {
    destroy() {
      destroyed = true;
      handle?.close();
      root.replaceChildren();
    },
  };
}
