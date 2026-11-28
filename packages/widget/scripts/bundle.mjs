// Builds the IIFE for the <script> tag (dist/v1.js). With --sync-app, also copies it to
// app/public/widget/v1.js, which is what findloot.xyz serves at /widget/v1.js.
import { build } from "esbuild";
import { rmSync, copyFileSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
rmSync(resolve(root, "dist"), { recursive: true, force: true });
const out = resolve(root, "dist/v1.js");

await build({
  entryPoints: [resolve(root, "src/iife.ts")],
  outfile: out,
  bundle: true,
  minify: true,
  format: "iife",
  target: ["es2020", "safari14", "chrome90", "firefox90"],
  legalComments: "none",
});

await build({
  entryPoints: [resolve(root, "src/index.ts")],
  outfile: resolve(root, "dist/index.js"),
  bundle: true,
  format: "esm",
  target: "es2020",
  legalComments: "none",
});

const bytes = readFileSync(out);
console.log(`dist/v1.js ${statSync(out).size} B (${gzipSync(bytes).length} B gzip)`);

if (process.argv.includes("--sync-app")) {
  const dest = resolve(root, "../../app/public/widget/v1.js");
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(out, dest);
  console.log(`copied to ${dest}`);
}
