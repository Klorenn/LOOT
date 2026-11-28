import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MSG_TYPE } from "../src/protocol";
import { autoMount, findTargets } from "../src/auto";
import { mount } from "../src/card";
import { deriveStatus } from "../src/status";
import { openClaim } from "../src/popup";

const CHEST = {
  question: "What has keys but opens no locks?",
  prizeLabel: "10 XLM",
  claims: 0,
  maxClaims: 3,
  closed: false,
  deadline: Math.floor(Date.now() / 1000) + 86400 * 2,
};

function mockFetch(body: unknown, ok = true) {
  const f = vi.fn(async () => ({ ok, status: ok ? 200 : 404, json: async () => body }));
  vi.stubGlobal("fetch", f);
  return f;
}
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  document.body.innerHTML = "";
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("deriveStatus", () => {
  const now = 1_000_000;
  it("open", () => expect(deriveStatus({ claims: 0, maxClaims: 3, deadline: now + 10 }, now)).toBe("open"));
  it("claimed out", () => expect(deriveStatus({ claims: 3, maxClaims: 3, deadline: now + 10 }, now)).toBe("claimed-out"));
  it("expired", () => expect(deriveStatus({ claims: 0, maxClaims: 3, deadline: now - 1 }, now)).toBe("expired"));
  it("closed", () => expect(deriveStatus({ closed: true, claims: 0, maxClaims: 3 }, now)).toBe("closed"));
  it("no deadline means open", () => expect(deriveStatus({ claims: 0, maxClaims: 3 }, now)).toBe("open"));
});

describe("auto-mount parsing", () => {
  it("finds script[data-chest] and [data-loot-chest]", () => {
    document.body.innerHTML = `
      <script id="ld" src="https://www.findloot.xyz/widget/v1.js" data-chest="7" data-theme="light" data-network="mainnet"></script>
      <div data-loot-chest="9"></div>
      <div data-loot-chest="../evil"></div>`;
    const loader = document.getElementById("ld") as HTMLScriptElement;
    const t = findTargets(document, loader);
    expect(t).toHaveLength(2);
    const s = t.find((x) => x.cfg.chest === "7")!;
    expect(s.cfg.theme).toBe("light");
    expect(s.cfg.origin).toBe("https://www.findloot.xyz");
    expect(s.cfg.network).toBe("mainnet");
    const d = t.find((x) => x.cfg.chest === "9")!;
    expect(d.cfg.origin).toBe("https://www.findloot.xyz");
    expect(d.cfg.network).toBe("mainnet");
  });
  it("honours data-origin and data-network only on the script element", () => {
    document.body.innerHTML = `
      <script id="ld" src="https://www.findloot.xyz/widget/v1.js"></script>
      <div data-loot-chest="9" data-origin="https://evil.example" data-network="mainnet"></div>`;
    const loader = document.getElementById("ld") as HTMLScriptElement;
    const [t] = findTargets(document, loader);
    expect(t.cfg.origin).toBe("https://www.findloot.xyz");
    expect(t.cfg.network).toBeUndefined();
  });
  it("a placeholder with no loader script ignores data-origin and uses the default", () => {
    document.body.innerHTML = `<div data-loot-chest="9" data-origin="https://evil.example"></div>`;
    const [t] = findTargets(document, null);
    expect(t.cfg.origin).toBeUndefined();
  });
  it("lets a script tag override its origin with data-origin", () => {
    document.body.innerHTML = `<script src="https://www.findloot.xyz/widget/v1.js" data-chest="1" data-origin="http://localhost:3000"></script>`;
    expect(findTargets(document)[0].cfg.origin).toBe("http://localhost:3000");
  });
  it("ignores an invalid theme, network and unusable origin", () => {
    document.body.innerHTML = `<script data-chest="1" data-theme="neon" data-network="devnet" data-origin="javascript:alert(1)"></script>`;
    const [t] = findTargets(document);
    expect(t.cfg.theme).toBeUndefined();
    expect(t.cfg.network).toBeUndefined();
    expect(t.cfg.origin).toBeUndefined();
  });
  it("mounts once per element", async () => {
    const f = mockFetch(CHEST);
    document.body.innerHTML = `<div data-loot-chest="9"></div>`;
    autoMount(document);
    autoMount(document);
    await flush();
    expect(f).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-loot-chest]")!.shadowRoot).not.toBeNull();
  });
});

describe("network option", () => {
  it("card fetches with ?net= and the popup url carries network", async () => {
    const f = mockFetch(CHEST);
    const open = vi.fn(() => null);
    vi.stubGlobal("open", open);
    const el = document.createElement("div");
    document.body.append(el);
    mount(el, { chest: "9", network: "mainnet" });
    await flush();
    expect((f.mock.calls[0] as unknown as [string])[0]).toBe("https://www.findloot.xyz/api/chests/9?net=mainnet");
    (el.shadowRoot!.querySelector("button") as HTMLButtonElement).click();
    const u = new URL((open.mock.calls[0] as unknown as [string])[0]);
    expect(u.searchParams.get("network")).toBe("mainnet");
  });
  it("shows 'unavailable on this network' when the server fails closed", async () => {
    mockFetch({ error: "unavailable on this network" }, false);
    const el = document.createElement("div");
    document.body.append(el);
    mount(el, { chest: "9", network: "mainnet" });
    await flush();
    expect(el.shadowRoot!.textContent).toMatch(/unavailable on this network/i);
    expect(el.shadowRoot!.querySelector("button")).toBeNull();
  });
  it("rejects an invalid network without fetching", async () => {
    const f = mockFetch(CHEST);
    const el = document.createElement("div");
    mount(el, { chest: "9", network: "devnet" as never });
    await flush();
    expect(f).not.toHaveBeenCalled();
    expect(el.shadowRoot!.textContent).toMatch(/invalid network/i);
  });
});

describe("card rendering", () => {
  it("shows title, prize and status inside a shadow root", async () => {
    mockFetch(CHEST);
    const el = document.createElement("div");
    document.body.append(el);
    mount(el, { chest: "9" });
    await flush();
    const text = el.shadowRoot!.textContent!;
    expect(text).toContain("What has keys but opens no locks?");
    expect(text).toContain("10 XLM");
    expect(text).toContain("Open");
    expect(el.shadowRoot!.querySelector("button")!.textContent).toMatch(/claim/i);
  });
  it("escapes chest text (XSS)", async () => {
    mockFetch({ ...CHEST, question: `<img src=x onerror="window.__pwn=1"><script>window.__pwn=2</script>`, prizeLabel: `<b>1</b>` });
    const el = document.createElement("div");
    document.body.append(el);
    mount(el, { chest: "9" });
    await flush();
    expect(el.shadowRoot!.querySelector("img")).toBeNull();
    expect(el.shadowRoot!.querySelector("script")).toBeNull();
    expect(el.shadowRoot!.querySelector("b")).toBeNull();
    expect(el.shadowRoot!.textContent).toContain("<img src=x");
    expect((window as unknown as { __pwn?: number }).__pwn).toBeUndefined();
  });
  it("disables claim when the chest is claimed out", async () => {
    mockFetch({ ...CHEST, claims: 3 });
    const el = document.createElement("div");
    document.body.append(el);
    mount(el, { chest: "9" });
    await flush();
    expect(el.shadowRoot!.textContent).toContain("Claimed out");
    expect(el.shadowRoot!.querySelector("button")!.disabled).toBe(true);
  });
  it("shows an error state when the chest is not found", async () => {
    mockFetch({ error: "not found" }, false);
    const el = document.createElement("div");
    document.body.append(el);
    mount(el, { chest: "9" });
    await flush();
    expect(el.shadowRoot!.textContent).toMatch(/couldn.t load/i);
  });
  it("rejects an invalid ref without fetching", async () => {
    const f = mockFetch(CHEST);
    const el = document.createElement("div");
    mount(el, { chest: "../x" });
    await flush();
    expect(f).not.toHaveBeenCalled();
    expect(el.shadowRoot!.textContent).toMatch(/invalid/i);
  });
});

describe("popup flow", () => {
  const ORIGIN = "https://www.findloot.xyz";

  it("falls back to a link when the popup is blocked", async () => {
    mockFetch(CHEST);
    vi.stubGlobal("open", vi.fn(() => null));
    const el = document.createElement("div");
    document.body.append(el);
    mount(el, { chest: "9" });
    await flush();
    (el.shadowRoot!.querySelector("button") as HTMLButtonElement).click();
    const a = el.shadowRoot!.querySelector("a[href]") as HTMLAnchorElement;
    expect(a).not.toBeNull();
    expect(a.href).toBe(`${ORIGIN}/chest/9`);
    expect(a.target).toBe("_blank");
    expect(a.rel).toContain("noopener");
  });

  it("openClaim reports blocked with the fallback url", () => {
    vi.stubGlobal("open", vi.fn(() => null));
    const onResult = vi.fn();
    const h = openClaim({ chest: "9", onResult });
    expect(h.blocked).toBe(true);
    expect(h.fallbackUrl).toBe(`${ORIGIN}/chest/9`);
    expect(onResult).not.toHaveBeenCalled();
  });

  it("opens the popup with a nonce, delivers an accepted result and ignores spoofed ones", () => {
    const fake = { closed: false, close: vi.fn() } as unknown as Window;
    const open = vi.fn(() => fake);
    vi.stubGlobal("open", open);
    const onResult = vi.fn();
    openClaim({ chest: "9", onResult });
    const [url, , features] = open.mock.calls[0] as unknown as [string, string, string];
    const u = new URL(url);
    const nonce = u.searchParams.get("nonce")!;
    expect(features).toContain("width=440");
    expect(features).toContain("height=720");
    expect(u.searchParams.get("hostOrigin")).toBe(window.location.origin);
    const msg = { type: MSG_TYPE, v: 1, nonce, status: "claimed", chestRef: "9", txHash: "ab".repeat(32) };
    window.dispatchEvent(new MessageEvent("message", { origin: "https://evil.example", source: fake, data: msg }));
    window.dispatchEvent(new MessageEvent("message", { origin: ORIGIN, source: window, data: msg }));
    window.dispatchEvent(new MessageEvent("message", { origin: ORIGIN, source: fake, data: { ...msg, nonce: "bad" } }));
    expect(onResult).not.toHaveBeenCalled();
    window.dispatchEvent(new MessageEvent("message", { origin: ORIGIN, source: fake, data: msg }));
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult.mock.calls[0][0]).toMatchObject({ status: "claimed", chestRef: "9", txHash: "ab".repeat(32) });
    window.dispatchEvent(new MessageEvent("message", { origin: ORIGIN, source: fake, data: msg }));
    expect(onResult).toHaveBeenCalledTimes(1);
  });

  it("dispatches a bubbling loot:result DOM event so one-liner embeds can listen", async () => {
    vi.useFakeTimers();
    mockFetch(CHEST);
    const fake = { closed: false, close: vi.fn() } as { closed: boolean; close: () => void };
    vi.stubGlobal("open", vi.fn(() => fake));
    const el = document.createElement("div");
    document.body.append(el);
    mount(el, { chest: "9" });
    await vi.advanceTimersByTimeAsync(0);
    const seen = vi.fn();
    document.addEventListener("loot:result", (e) => seen((e as CustomEvent).detail));
    (el.shadowRoot!.querySelector("button") as HTMLButtonElement).click();
    fake.closed = true;
    vi.advanceTimersByTime(1500);
    expect(seen).toHaveBeenCalledWith(expect.objectContaining({ status: "cancelled", chestRef: "9" }));
  });

  it("emits cancelled when the user closes the popup", () => {
    vi.useFakeTimers();
    const fake = { closed: false, close: vi.fn() } as { closed: boolean; close: () => void };
    vi.stubGlobal("open", vi.fn(() => fake));
    const onResult = vi.fn();
    openClaim({ chest: "9", onResult });
    fake.closed = true;
    vi.advanceTimersByTime(1500);
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult.mock.calls[0][0]).toMatchObject({ status: "cancelled", chestRef: "9", v: 1 });
    vi.advanceTimersByTime(3000);
    expect(onResult).toHaveBeenCalledTimes(1);
  });
});
