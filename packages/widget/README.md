# @findloot/widget

Embed a Loot chest card on any site. The proof, the passkey and the relayer run in a findloot.xyz popup; the host page only gets the result over an origin-checked `postMessage`.

## One line

```html
<script src="https://www.findloot.xyz/widget/v1.js" data-chest="6" async></script>
```

Or a placeholder (the script can be anywhere on the page):

```html
<div data-loot-chest="6" data-theme="light"></div>
<script src="https://www.findloot.xyz/widget/v1.js" async></script>
```

Attributes: `data-chest` / `data-loot-chest` (chest ref: the numeric id or the code from `/chest/<code>`), `data-theme` (`dark` | `light`), and on the `<script>` tag only: `data-origin` (Loot origin, defaults to the origin the script was loaded from) and `data-network` (`mainnet` | `testnet`). Placeholders inherit origin and network from the script tag; their own `data-origin` / `data-network` are ignored, because sanitized user HTML can carry `data-*` attributes. Use `mount({ origin })` in JS as the explicit override.

Set the network: the same numeric id is a different chest on mainnet and testnet. The card reads the chest with `?net=` and, if the browser is set to the other network, the popup shows a "Switch to Mainnet and continue" (or Testnet) button instead of claiming. Nothing is claimed and nothing is posted to your page until the player presses it (or cancels); the switch happens on findloot.xyz only after that explicit click. The widget script itself never changes the user's network cookie.

Each result is also dispatched as a bubbling DOM event, so one-liner embeds can listen:

```js
document.addEventListener("loot:result", (e) => console.log(e.detail));
```

## npm

```bash
npm i @findloot/widget
```

```ts
import { mount, openClaim } from "@findloot/widget";

mount(document.getElementById("slot")!, {
  chest: "6",
  theme: "dark",            // "dark" | "light"
  network: "testnet",      // "mainnet" | "testnet"
  origin: "https://www.findloot.xyz", // optional
  onResult: (r) => console.log(r.status, r.txHash),
});

// headless: call from a click handler (user gesture), or the browser blocks the popup
button.onclick = () => {
  const h = openClaim({ chest: "6", onResult: (r) => console.log(r) });
  if (h.blocked) location.href = h.fallbackUrl;
};
```

Also exported: `autoMount()`, `findTargets()`, `acceptMessage()`, `createNonce()`, `normalizeOrigin()`, `MSG_TYPE`, `PROTOCOL_VERSION`.

## Message protocol

```ts
{ type: "loot:claim:result", v: 1, nonce: string, status: "claimed" | "cancelled" | "error",
  chestRef: string, txHash?: string, error?: string }
```

## Security model

- The widget opens the popup with `hostOrigin` (its own `location.origin`) and a random 128-bit `nonce`.
- The widget accepts a message only if `event.origin` equals the configured Loot origin **and** `event.source` is the popup it opened **and** `type`, `v === 1`, `nonce` and `chestRef` match. Anything else is dropped. Only known fields are passed to `onResult`, and `error` is capped at 300 characters.
- The popup validates `hostOrigin` (https only, `http://localhost` in dev; never `*`, `null`, `javascript:`, paths or credentials) and posts to `window.opener` with `targetOrigin = hostOrigin`, never `"*"`. It sends only status, chest ref and tx hash: no answer, proof input or key.
- The popup route is served with `frame-ancestors 'none'` and without `Cross-Origin-Opener-Policy: same-origin`, so it cannot be framed but keeps `window.opener`.
- The card renders chest text with `textContent` inside a Shadow DOM: chest titles are user content and are never parsed as HTML, and host CSS cannot restyle the card.
- Passkeys are bound to findloot.xyz, so the player has the same smart wallet on every site that embeds Loot.

- Users should check that the popup's address bar shows findloot.xyz before signing anything. Pop-up windows are the one place a phishing page can imitate the flow, so hosts must not set `origin` from untrusted input.
- Private chests that need the `#s=` salt fragment are not supported; in the popup the fragment is read once and later `hashchange` events are ignored.

## Popup blocked

The popup opens in the click handler. If `window.open` returns `null`, the card shows a link that opens the claim page (`{origin}/chest/{ref}`) in a new tab, and `openClaim` returns `{ blocked: true, fallbackUrl }`. If the user closes the popup, `onResult` gets `status: "cancelled"`.

## Browser support

Desktop Chrome and Safari, iOS Safari. Firefox is best-effort. Only the Chromium path has been exercised so far (see `examples/widget-demo/README.md`).

## Build

`npm run build` writes `dist/index.js` (ESM), the type declarations and `dist/v1.js` (IIFE, about 4 kB gzip). `npm run sync-app` also copies the IIFE to `app/public/widget/v1.js`, which the app serves at `/widget/v1.js` (cache: 1 hour, stale-while-revalidate 1 day). Rebuild and commit that file after every widget change.
