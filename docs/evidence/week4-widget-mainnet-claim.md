# LOOT mainnet claim through the widget demo page (2026-12-03)

Week 4 "done when" in [docs/instawards-sow.md](../instawards-sow.md): the demo page claims a mainnet chest through the widget.

| Item | Value |
|---|---|
| Page | [`examples/widget-demo/index.html`](../../examples/widget-demo/index.html), served locally on the maintainer's computer at `http://127.0.0.1:8777/index.html?chest=1000000001&network=mainnet` (a different origin from findloot.xyz) |
| Widget | `https://www.findloot.xyz/widget/v1.js` (`@findloot/widget` 0.1.0), production deploy of main `0559937` |
| Chest | registry v2 mainnet chest 1 ([`rl9x373e`](https://www.findloot.xyz/chest/rl9x373e?net=mainnet)), 1 XLM × 1, created by the maintainer |
| Player | `GCLIUGHW…DGPN`, a person outside the team, who solved the chest in the LOOT popup |
| Claim tx | [`1c03afb2…7789`](https://stellar.expert/explorer/public/tx/1c03afb271b34f3222cd7623dd2a3aa1b791b1d140e92abe74e617d3b2817789), successful, ledger 65802954, 2026-12-03 12:28 UTC |
| Call | `claim(chest_id = 1, recipient = GCLIUGHW…DGPN, …)` on registry v2 [`CDPSTFC4…JETD`](https://stellar.expert/explorer/public/contract/CDPSTFC4LEYHR2UEPK3APZCJQJNPY6XEPWCWVPKRBYUCNDTUR2G7JETD) |
| Fee payer | the LOOT relayer `GBAYZE36…GNYW` (the player paid no fee) |
| Chest state after | `claims = 1 / max_claims = 1` (sold out) |

Flow: the player clicked **Claim** on the widget card, the findloot.xyz popup opened, the browser was set to testnet so the popup showed **Switch to Mainnet and continue** (added in #30), the player switched, answered, and the popup submitted the claim through the relayer. The host page only received the result over `postMessage`.

Before this claim, a stolen proof for the same chest was rejected on mainnet with `InvalidProof`: see [week4-mainnet-negative-txs.md](week4-mainnet-negative-txs.md).
