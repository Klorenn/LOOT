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
| Chrome desktop (macOS, Freighter) | yes | yes | not run | yes, mainnet chest 1, tx [`1c03afb2…7789`](https://stellar.expert/explorer/public/tx/1c03afb271b34f3222cd7623dd2a3aa1b791b1d140e92abe74e617d3b2817789) (2026-12-03) |
| Safari desktop (real Safari) | not run | not run | not run | not run |
| WebKit headless (Playwright webkit-2140, 2026-12-03) | yes | yes | yes | not run |
| iOS Safari | pending simulator run | pending simulator run | pending simulator run | not run |
| Firefox 135.0 headless (Playwright firefox-1475, 2026-12-03) | yes | yes | yes | not run |
| Chromium headless (Playwright 1.51.1 chromium-1161, 2026-12-03) | yes | yes | yes | not run (passkey) |

The headless rows are now checked by CI (`widget-e2e` job in `.github/workflows/ci.yml`). They run `packages/widget/e2e/widget.spec.ts` against a local stub Loot (`npm run e2e` in `packages/widget`). Playwright WebKit is not Safari: it shares the engine but not Safari's popup blocker, ITP or iOS behaviour, so real Safari and iOS Safari stay unverified. No widget code change was needed for WebKit or Firefox.

## Hosted demo (testnet)

Expected URL once Pages is enabled: https://klorenn.github.io/LOOT/ . It is published by `.github/workflows/widget-demo-pages.yml` and always uses `network=testnet` (the workflow runs `examples/widget-demo/build-pages.sh`, which pins network, chest and origin in the published copy). `TESTNET_CHEST` in that workflow is a placeholder the maintainer must set to a live testnet chest ref.
