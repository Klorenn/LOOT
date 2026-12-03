#!/usr/bin/env bash
# Builds the GitHub Pages copy of the demo: testnet only, no query-string overrides.
set -euo pipefail
out="${1:?usage: build-pages.sh <out-dir>}"
chest="${TESTNET_CHEST:-6}"
here="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$out"
cp "$here/index.html" "$out/index.html"
# sed -i.bak works on both GNU and BSD sed
sed -i.bak 's|q.get("network") \|\| "testnet"|"testnet"|' "$out/index.html"
sed -i.bak "s|q.get(\"chest\") \\|\\| \"6\"|\"${chest}\"|" "$out/index.html"
sed -i.bak 's|q.get("origin") \|\| "https://www.findloot.xyz"|"https://www.findloot.xyz"|' "$out/index.html"
rm -f "$out/index.html.bak"
grep -q "var chest = \"${chest}\";" "$out/index.html"
grep -q 'data-network", "testnet"' "$out/index.html"
grep -q 'var origin = "https://www.findloot.xyz";' "$out/index.html"
if grep -qi mainnet "$out/index.html"; then echo "mainnet reference in published demo" >&2; exit 1; fi
touch "$out/.nojekyll"
