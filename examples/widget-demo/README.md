# Loot widget demo

A static page that embeds a testnet chest with the one-line script and logs each `loot:result` event.

## Run it against a local Loot

```bash
# terminal 1: the app (serves /widget/v1.js and the popup)
cd app && npm run dev -- -p 3100

# terminal 2: the demo, on a different origin
npx serve examples/widget-demo -l 5173
# open http://localhost:5173/?origin=http://localhost:3100&chest=6
```

`http://localhost:*` is accepted as a host origin only when the app runs in dev mode. In production only https origins can receive results.

## Against production

Open the page with no query string. It loads `https://www.findloot.xyz/widget/v1.js` and chest `6`.

## Browser test matrix

| Browser | Card renders | Popup opens | `cancelled` on close | `claimed` result |
| --- | --- | --- | --- | --- |
| Chrome desktop (Chromium, headless) | yes | yes | yes | not run (passkey) |
| Chrome desktop (macOS, Freighter) | yes | yes | not run | yes, mainnet chest 1, tx [`1c03afb2…7789`](https://stellar.expert/explorer/public/tx/1c03afb271b34f3222cd7623dd2a3aa1b791b1d140e92abe74e617d3b2817789) (2026-12-03) |
| Safari desktop | not run | not run | not run | not run |
| iOS Safari | not run | not run | not run | not run |
| Firefox | not run | not run | not run | not run |
