#!/usr/bin/env bash
# DRY RUN — NO ES PARA MAINNET. Ensaya la ceremonia entera en una sola máquina:
# init → 2 contribuciones dummy (entropía solo de /dev/urandom) → beacon con un ledger
# YA CERRADO (pasado, o sea predecible) → export → cargo test del verificador generado.
#
#   ./dryrun.sh <ledger_seq_pasado> [mainnet|testnet]
#
# Todo queda en work/dryrun/ (ignorado por git).
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
export WORK="$DIR/work/dryrun"
source "$DIR/lib.sh"

[ $# -ge 1 ] || die "uso: $0 <ledger_seq_pasado> [mainnet|testnet]"
SEQ="$1"; NET="${2:-mainnet}"

mkdir -p "$WORK"
[ -f "$PTAU" ] || cp "$DIR/work/$PTAU_NAME" "$PTAU" 2>/dev/null || "$DIR/fetch_ptau.sh" --skip-verify
rm -f "$WORK"/chest_*.zkey*

export NONINTERACTIVE_DRY_RUN=1
"$DIR/init.sh"
"$DIR/contribute.sh" "$WORK/chest_0000.zkey" "$WORK/chest_0001.zkey" "DRY RUN dummy #1"
"$DIR/contribute.sh" "$WORK/chest_0001.zkey" "$WORK/chest_0002.zkey" "DRY RUN dummy #2"
"$DIR/verify.sh" "$WORK/chest_0002.zkey"
"$DIR/beacon.sh" "$WORK/chest_0002.zkey" "$WORK/chest_final.zkey" "$SEQ" "$NET"
"$DIR/export.sh" "$WORK/chest_final.zkey" "$WORK/export"

echo "== cargo test del verificador generado =="
# soroban-sdk 27.0.6 pide rustc >= 1.91 (ej. CARGO="cargo +stable" con rustup).
(cd "$WORK/export/verifier" && ${CARGO:-cargo} test 2>&1 | tail -8)
(cd "$WORK/export/verifier" && ${CARGO:-cargo} build --release --target wasm32v1-none 2>&1 | tail -1 \
  && shasum -a 256 target/wasm32v1-none/release/chestzk_verifier.wasm)
echo "== DRY RUN OK (NO usar para mainnet) =="
