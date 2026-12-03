// Two local origins for the widget e2e: the demo page (host site) and a stub "Loot" (script, chest API, claim popup).
import http from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const demoDir = path.resolve(here, "../../../examples/widget-demo");
// built by `npm run pree2e` (scripts/bundle.mjs) from src, so the e2e always tests the current source
const bundle = path.resolve(here, "../dist/v1.js");
const HOST_PORT = Number(process.env.E2E_HOST_PORT ?? 47173);
const LOOT_PORT = Number(process.env.E2E_LOOT_PORT ?? 47174);

const chest = {
  question: "What has keys but opens no locks?",
  prizeLabel: "10 XLM",
  claims: 0,
  maxClaims: 3,
  closed: false,
  deadline: Math.floor(Date.now() / 1000) + 86400 * 2,
};

http
  .createServer(async (req, res) => {
    res.setHeader("access-control-allow-origin", "*");
    const url = new URL(req.url, "http://x");
    if (url.pathname === "/") return res.writeHead(200, { "content-type": "text/html" }).end(await readFile(path.join(demoDir, "index.html")));
    res.writeHead(404).end();
  })
  .listen(HOST_PORT, "127.0.0.1");

http
  .createServer(async (req, res) => {
    res.setHeader("access-control-allow-origin", "*");
    const url = new URL(req.url, "http://x");
    if (url.pathname === "/widget/v1.js")
      return res.writeHead(200, { "content-type": "text/javascript" }).end(await readFile(bundle));
    if (url.pathname.startsWith("/api/chests/"))
      return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(chest));
    if (url.pathname.startsWith("/widget/claim/"))
      return res.writeHead(200, { "content-type": "text/html" }).end("<!doctype html><title>claim</title><p>stub claim popup</p>");
    res.writeHead(404).end();
  })
  .listen(LOOT_PORT, "127.0.0.1");
