# Changelog

## 0.1.0

### Added
- `mount`, `openClaim`, `autoMount` and the `<script data-chest>` / `[data-loot-chest]` one-liner.
- Chest card (title, prize, deadline, claims, status) in a Shadow DOM with dark and light themes.
- Popup claim flow with a versioned, nonce-bound, origin- and source-checked `postMessage` protocol (`loot:claim:result`, v1).
- Popup-blocked fallback link and `cancelled` on user close.
- `loot:result` bubbling DOM event.
- IIFE bundle served at `https://www.findloot.xyz/widget/v1.js`.
- `network` option and `data-network` (script tag only); `data-origin` is honoured only on the script tag.
