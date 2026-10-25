#!/usr/bin/env bash
# Fase 1: baja el Powers of Tau público de Hermez (2^12), chequea el blake2b publicado por snarkjs
# y lo verifica entero con `snarkjs powersoftau verify` (recalcula las 54 contribuciones + beacon).
# Uso: ./fetch_ptau.sh [--skip-verify]
source "$(dirname "$0")/lib.sh"
need curl; need python3; need "$SNARKJS"

mkdir -p "$WORK"
if [ ! -f "$PTAU" ]; then
  echo "== Bajando $PTAU_URL =="
  curl -sSL --fail -o "$PTAU.part" "$PTAU_URL"
  mv "$PTAU.part" "$PTAU"
fi

echo "== blake2b-512 =="
check_ptau
echo "OK  $PTAU_BLAKE2B"
print_sha "ptau sha256:" "$PTAU"

if [ "${1:-}" != "--skip-verify" ]; then
  echo "== snarkjs powersoftau verify (tarda varios minutos) =="
  "$SNARKJS" powersoftau verify "$PTAU" | tee "$WORK/ptau_verify.log"
  grep -q "Powers of Tau Ok" "$WORK/ptau_verify.log" || die "powersoftau verify no dio OK"
fi
