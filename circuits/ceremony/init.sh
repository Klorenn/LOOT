#!/usr/bin/env bash
# Fase 2, paso 0: setup Groth16 desde el r1cs congelado + ptau público → chest_0000.zkey.
# chest_0000 NO tiene contribuciones: es determinístico (cualquiera puede regenerarlo y comparar el sha).
# Uso: ./init.sh
source "$(dirname "$0")/lib.sh"
need "$SNARKJS"

check_r1cs
check_ptau

OUT="$WORK/chest_0000.zkey"
[ -e "$OUT" ] && die "$OUT ya existe; borralo a mano si querés reiniciar la ceremonia"

"$SNARKJS" groth16 setup "$R1CS" "$PTAU" "$OUT"

echo
echo "== Hashes iniciales (al TRANSCRIPT) =="
print_sha "r1cs sha256:" "$R1CS"
print_sha "ptau sha256:" "$PTAU"
print_sha "chest_0000.zkey sha256:" "$OUT"
