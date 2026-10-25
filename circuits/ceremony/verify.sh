#!/usr/bin/env bash
# Verifica la cadena COMPLETA de una zkey: r1cs congelado + ptau público + cada contribución
# (y el beacon si lo hay). Imprime la lista de contribuciones con sus hashes: comparalos con lo
# que cada participante reportó.
#
#   ./verify.sh <zkey>            # cualquiera de la cadena: chest_0001, chest_0002, final…
source "$(dirname "$0")/lib.sh"
need "$SNARKJS"

[ $# -eq 1 ] || die "uso: $0 <zkey>"
ZKEY="$1"
[ -f "$ZKEY" ] || die "no existe $ZKEY"
check_r1cs
check_ptau

LOG="$ZKEY.verify.log"
"$SNARKJS" zkey verify "$R1CS" "$PTAU" "$ZKEY" -v 2>&1 | sed -E 's/\x1b\[[0-9;]*m//g' | tee "$LOG"
grep -q "ZKey Ok!" "$LOG" || die "zkey verify FALLÓ (ver $LOG)"
echo
print_sha "zkey sha256:" "$ZKEY"
echo "OK — log en $LOG"
