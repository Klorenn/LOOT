#!/usr/bin/env bash
# Fase 2: UNA contribución. La corre cada participante en su máquina.
#
#   ./contribute.sh <anterior.zkey> <siguiente.zkey> "<Tu nombre>"
#
# Entropía = lo que tipeás (no se muestra) + 64 bytes de una fuente aleatoria
# (default /dev/urandom; RNG por hardware con ENTROPY_DEVICE=/dev/hwrng o similar).
# La entropía vive solo en memoria del shell y se le pasa a snarkjs por stdin
# (nunca como argumento: no aparece en `ps` ni en el historial) y nunca toca disco.
#
# Al terminar mandá DOS cosas al coordinador: el archivo <siguiente.zkey> y el
# "Contribution Hash" que imprime (también queda en <siguiente.zkey>.contribution.txt).
source "$(dirname "$0")/lib.sh"
need "$SNARKJS"

[ $# -eq 3 ] || die "uso: $0 <anterior.zkey> <siguiente.zkey> \"<nombre>\""
PREV="$1"; NEXT="$2"; NAME="$3"
[ -f "$PREV" ] || die "no existe $PREV"
[ -e "$NEXT" ] && die "$NEXT ya existe"
ENTROPY_DEVICE="${ENTROPY_DEVICE:-/dev/urandom}"
[ -r "$ENTROPY_DEVICE" ] || die "no puedo leer $ENTROPY_DEVICE"

echo "== Contribución de: $NAME =="
echo "zkey anterior: $PREV"
print_sha "  sha256:" "$PREV"

TYPED=""
if [ -z "${NONINTERACTIVE_DRY_RUN:-}" ]; then
  # Interactivo: tipeá algo largo y aleatorio (aporreá el teclado). No se muestra en pantalla.
  read -rs -p "Tipeá entropía (aporreá el teclado, Enter al final): " TYPED; echo
  [ ${#TYPED} -ge 20 ] || die "muy corto; tipeá al menos 20 caracteres"
fi
RNG="$(head -c 64 "$ENTROPY_DEVICE" | base64 | tr -d '\n')"

LOG="$NEXT.contribution.txt"
# snarkjs pide la entropía por stdin cuando no se pasa -e. El log no la contiene.
printf '%s%s\n' "$TYPED" "$RNG" \
  | "$SNARKJS" zkey contribute "$PREV" "$NEXT" --name="$NAME" -v 2>&1 \
  | tee "$LOG.tmp"
unset TYPED RNG

grep -q "Contribution Hash" "$LOG.tmp" || { rm -f "$LOG.tmp"; die "snarkjs no reportó Contribution Hash"; }
{
  echo "participant: $NAME"
  echo "date_utc: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "prev_zkey_sha256: $(sha256 "$PREV")"
  echo "next_zkey_sha256: $(sha256 "$NEXT")"
  echo "contribution_hash:"
  # snarkjs imprime el hash (blake2b-512) en 4 líneas después de "Contribution Hash:"
  grep -A4 "Contribution Hash" "$LOG.tmp" | tail -4 | sed -E 's/\x1b\[[0-9;]*m//g' | tr -d '\t' | sed 's/^/  /'
} > "$LOG"
rm -f "$LOG.tmp"

echo
echo "== LISTO. Mandá al coordinador: =="
echo "  1) $NEXT"
echo "  2) el contenido de $LOG:"
cat "$LOG"
echo
echo "Después de mandar, podés borrar tu copia de $NEXT. No guardaste entropía en ningún lado."
