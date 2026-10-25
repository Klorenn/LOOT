#!/usr/bin/env bash
# Beacon final: aplica un valor público e impredecible fijado DE ANTEMANO.
# El valor es el hash de un ledger FUTURO de Stellar cuyo número se anuncia públicamente
# DESPUÉS de publicar el hash de la última contribución y ANTES de que ese ledger cierre.
# Así nadie (ni el último contribuyente ni el coordinador) puede elegir/sesgar el beacon.
#
#   ./beacon.sh <última.zkey> <final.zkey> <ledger_seq> [mainnet|testnet]
#
# Si el ledger todavía no cerró, el script espera (poll a Horizon) hasta que cierre.
# Cross-check opcional contra un segundo Horizon (HORIZON_ALT) para no depender de uno solo.
source "$(dirname "$0")/lib.sh"
need "$SNARKJS"; need curl; need jq

[ $# -ge 3 ] || die "uso: $0 <última.zkey> <final.zkey> <ledger_seq> [mainnet|testnet]"
PREV="$1"; OUT="$2"; SEQ="$3"; NET="${4:-mainnet}"
[ -f "$PREV" ] || die "no existe $PREV"
[ -e "$OUT" ] && die "$OUT ya existe"
[[ "$SEQ" =~ ^[0-9]+$ ]] || die "ledger_seq tiene que ser un número"

case "$NET" in
  mainnet) HORIZON="${HORIZON:-https://horizon.stellar.org}"; HORIZON_ALT="${HORIZON_ALT:-https://horizon.stellar.lobstr.co}";;
  testnet) HORIZON="${HORIZON:-https://horizon-testnet.stellar.org}"; HORIZON_ALT="${HORIZON_ALT:-}";;
  *) die "red desconocida: $NET";;
esac

fetch_ledger() { curl -sS --fail "$1/ledgers/$SEQ" 2>/dev/null; }

echo "== Esperando el ledger $SEQ en $NET ($HORIZON) =="
while :; do
  if J="$(fetch_ledger "$HORIZON")"; then break; fi
  LAST="$(curl -sS "$HORIZON/ledgers?order=desc&limit=1" | jq -r '._embedded.records[0].sequence')"
  echo "  último cerrado: $LAST — faltan ~$(( (SEQ - LAST) * 6 ))s"
  sleep 15
done

HASH="$(jq -r .hash <<<"$J")"
CLOSED="$(jq -r .closed_at <<<"$J")"
[[ "$HASH" =~ ^[0-9a-f]{64}$ ]] || die "hash inesperado: $HASH"

if [ -n "$HORIZON_ALT" ]; then
  if J2="$(fetch_ledger "$HORIZON_ALT")"; then
    [ "$(jq -r .hash <<<"$J2")" = "$HASH" ] || die "los Horizons NO coinciden en el hash del ledger $SEQ"
    echo "cross-check OK contra $HORIZON_ALT"
  else
    echo "AVISO: no pude consultar $HORIZON_ALT; sigo solo con $HORIZON" >&2
  fi
fi

echo "ledger:     $SEQ ($NET)"
echo "closed_at:  $CLOSED"
echo "hash:       $HASH"
echo "iter exp:   $BEACON_ITER_EXP"

LOG="$OUT.beacon.txt"
"$SNARKJS" zkey beacon "$PREV" "$OUT" "$HASH" "$BEACON_ITER_EXP" \
  -n="Final Beacon: Stellar $NET ledger $SEQ" -v 2>&1 | sed -E 's/\x1b\[[0-9;]*m//g' | tee "$LOG.tmp"
grep -q "Contribution Hash" "$LOG.tmp" || die "snarkjs no reportó Contribution Hash"
{
  echo "network: $NET"
  echo "ledger_seq: $SEQ"
  echo "ledger_closed_at: $CLOSED"
  echo "ledger_hash (beacon): $HASH"
  echo "horizon: $HORIZON/ledgers/$SEQ"
  echo "iterations_exp: $BEACON_ITER_EXP"
  echo "prev_zkey_sha256: $(sha256 "$PREV")"
  echo "final_zkey_sha256: $(sha256 "$OUT")"
  echo "contribution_hash:"
  grep -A4 "Contribution Hash" "$LOG.tmp" | tail -4 | tr -d '\t' | sed 's/^/  /'
} > "$LOG"
rm -f "$LOG.tmp"
echo
cat "$LOG"
