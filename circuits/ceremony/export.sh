#!/usr/bin/env bash
# Exporta todo lo que sale de la zkey final:
#   <out>/verification_key.json         VK snarkjs
#   <out>/verifier/                     crate Soroban con la VK embebida (soroban-verifier-gen) + test vector
#   <out>/app/zk/chest.wasm             circuito (sin cambios; el r1cs/wasm están congelados)
#   <out>/app/zk/chest_final.zkey       proving key para la app
#   <out>/proof.json, public.json       prueba de ejemplo (input de circuits/build/input.json)
#   <out>/SHA256SUMS
#
#   ./export.sh <final.zkey> <out_dir>
#
# Antes de exportar re-verifica la cadena completa (verify.sh). No toca contracts/verifier
# ni app/public/zk: copiar es un paso manual y deliberado (ver README, "Después de la ceremonia").
source "$(dirname "$0")/lib.sh"
need "$SNARKJS"; need node; need soroban-verifier-gen

[ $# -eq 2 ] || die "uso: $0 <final.zkey> <out_dir>"
ZKEY="$1"; OUT="$2"
[ -f "$ZKEY" ] || die "no existe $ZKEY"
[ "$(sha256 "$CIRCUIT_WASM")" = "$CIRCUIT_WASM_SHA256" ] || die "chest.wasm cambió; no coincide con el r1cs congelado"
mkdir -p "$OUT/app/zk"

echo "== 1. Verificar cadena completa =="
"$CEREMONY_DIR/verify.sh" "$ZKEY"
grep -q "Final Beacon" "$ZKEY.verify.log" || echo "AVISO: la zkey NO tiene beacon final" >&2

echo "== 2. Verification key =="
"$SNARKJS" zkey export verificationkey "$ZKEY" "$OUT/verification_key.json"

echo "== 3. Prueba de ejemplo (witness → prove → verify) =="
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
node "$CIRCUITS_DIR/build/chest_js/generate_witness.js" "$CIRCUIT_WASM" "$CIRCUITS_DIR/build/input.json" "$TMP/witness.wtns"
"$SNARKJS" groth16 prove "$ZKEY" "$TMP/witness.wtns" "$OUT/proof.json" "$OUT/public.json"
"$SNARKJS" groth16 verify "$OUT/verification_key.json" "$OUT/public.json" "$OUT/proof.json" | tee "$OUT/groth16_verify.log"
grep -q "OK!" "$OUT/groth16_verify.log" || die "groth16 verify falló"

echo "== 4. Verificador Soroban (VK embebida + test vector) =="
soroban-verifier-gen --vk "$OUT/verification_key.json" --proof "$OUT/proof.json" --public "$OUT/public.json" \
  --out "$OUT/verifier" --crate-name chestzk-verifier --force
# Mismas versiones exactas de dependencias que el verificador desplegado (el generado resuelve las últimas).
cp "$CIRCUITS_DIR/../contracts/verifier/Cargo.lock" "$OUT/verifier/Cargo.lock"

echo "== 5. Assets de la app =="
cp "$CIRCUIT_WASM" "$OUT/app/zk/chest.wasm"
cp "$ZKEY" "$OUT/app/zk/chest_final.zkey"

(cd "$OUT" && shasum -a 256 verification_key.json app/zk/chest.wasm app/zk/chest_final.zkey verifier/src/lib.rs > SHA256SUMS)
echo
cat "$OUT/SHA256SUMS"
echo "OK — export en $OUT"
