#!/usr/bin/env bash
# Loot · ceremonia Groth16 · constantes y helpers comunes. Se hace `source` desde los demás scripts.
set -euo pipefail

CEREMONY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CIRCUITS_DIR="$(cd "$CEREMONY_DIR/.." && pwd)"

# Directorio de trabajo (zkeys intermedias, ptau, logs). Ignorado por git.
WORK="${WORK:-$CEREMONY_DIR/work}"

# --- Circuito congelado ---------------------------------------------------
# La ceremonia es para ESTE r1cs. Si el sha cambia, la ceremonia no sirve: hay que empezar de nuevo.
R1CS="$CIRCUITS_DIR/build/chest.r1cs"
R1CS_SHA256="c7696685542f119b8b37e748a23b3556181048cb4dadcab7fceef797505403d2"
CIRCUIT_WASM="$CIRCUITS_DIR/build/chest_js/chest.wasm"
CIRCUIT_WASM_SHA256="53d2ae693ea92495be4d7b48d8f898b8598b5fe49dc87a4b9be6524d6446af36"

# --- Fase 1: Powers of Tau público (Hermez / Polygon, 54 contribuciones + beacon) ---
# Fuente y hash: https://github.com/iden3/snarkjs#7-prepare-phase-2 (tabla "Prepared (phase2) Ptau files")
# Ceremonia: https://github.com/weijiekoh/perpetualpowersoftau (Perpetual Powers of Tau, fase Hermez)
PTAU_NAME="powersOfTau28_hez_final_12.ptau"
PTAU_URL="${PTAU_URL:-https://circom.info/$PTAU_NAME}"
PTAU_BLAKE2B="ded2694169b7b08e898f736d5de95af87c3f1a64594013351b1a796dbee393bd825f88f9468c84505ddd11eb0b1465ac9b43b9064aa8ec97f2b73e04758b8a4a"
PTAU="$WORK/$PTAU_NAME"

# --- Beacon -----------------------------------------------------------------
BEACON_ITER_EXP=10

SNARKJS="${SNARKJS:-snarkjs}"

die() { echo "ERROR: $*" >&2; exit 1; }

sha256() { shasum -a 256 "$1" | awk '{print $1}'; }

# blake2b-512 (lo que publica snarkjs para los ptau). LibreSSL de macOS no lo trae; python sí.
blake2b512() {
  python3 -I -c 'import hashlib,sys
h=hashlib.blake2b()
with open(sys.argv[1],"rb") as f:
    for c in iter(lambda: f.read(1<<20), b""): h.update(c)
print(h.hexdigest())' "$1"
}

need() { command -v "$1" >/dev/null 2>&1 || die "falta '$1' en el PATH"; }

check_r1cs() {
  [ -f "$R1CS" ] || die "no existe $R1CS"
  local got; got="$(sha256 "$R1CS")"
  [ "$got" = "$R1CS_SHA256" ] || die "r1cs cambió: $got (esperado $R1CS_SHA256). La ceremonia es para el circuito congelado."
}

check_ptau() {
  [ -f "$PTAU" ] || die "falta $PTAU — corré ./fetch_ptau.sh"
  local got; got="$(blake2b512 "$PTAU")"
  [ "$got" = "$PTAU_BLAKE2B" ] || die "blake2b del ptau no coincide: $got"
}

# Mostrar el sha256 de un archivo con etiqueta, para pegar en el TRANSCRIPT.
print_sha() { printf '%-28s %s\n' "$1" "$(sha256 "$2")"; }
