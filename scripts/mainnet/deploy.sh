#!/usr/bin/env bash
# Loot · mainnet deploy of the factory (+ chest-one wasm upload).
#
# DRY-RUN BY DEFAULT. Nothing is sent unless you pass --execute.
#
#   scripts/mainnet/deploy.sh                 # dry-run: preflight + print every command + cost estimate
#   scripts/mainnet/deploy.sh --execute       # really send (spends XLM)
#
# Env:
#   SOURCE              stellar identity name (or G... pubkey in dry-run) paying for the deploy   [required]
#   ADMIN, TREASURY     G... addresses (required with --execute; dry-run falls back to testnet json)
#   VERIFIER_ID         post-ceremony verifier contract id (C...). Otherwise read from a ceremony
#                       manifest under circuits/ (see find_verifier). REFUSES if neither exists.
#   CREATION_FEE_STROOPS, DAILY_FEE_BPS, MAX_DURATION_DAYS   default: deployments/factory-testnet.json
#   RPC_URL             default https://mainnet.sorobanrpc.com
#   HORIZON_URL         default https://horizon.stellar.org (only for the balance check)
#   WASM_DIR            use prebuilt wasm (chestzk_factory.wasm, chestzk_chest_one.wasm) instead of building
#   MIN_BALANCE_XLM     preflight minimum source balance (default 60)
set -euo pipefail

EXECUTE=0
for a in "$@"; do
  case "$a" in
    --execute) EXECUTE=1 ;;
    -h|--help) sed -n 2,20p "$0"; exit 0 ;;
    *) echo "unknown arg: $a" >&2; exit 2 ;;
  esac
done

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

MAINNET_PASSPHRASE="Public Global Stellar Network ; September 2015"
RPC_URL="${RPC_URL:-https://mainnet.sorobanrpc.com}"
HORIZON_URL="${HORIZON_URL:-https://horizon.stellar.org}"
MIN_BALANCE_XLM="${MIN_BALANCE_XLM:-60}"
TESTNET_JSON="deployments/factory-testnet.json"
OUT_JSON="deployments/factory-mainnet.json"
OUT_DIR="${WASM_DIR:-$ROOT/.build-mainnet}"

# Estimated XLM (mem ops/mainnet-costs, 2026-10-25: simulated, ~all rent for 120d TTL).
EST_CHEST_UPLOAD=17.51
EST_FACTORY_UPLOAD=15.66
EST_FACTORY_DEPLOY=0.5

die()  { echo "REFUSING: $*" >&2; exit 1; }
warn() { echo "WARNING: $*" >&2; }
step() { echo; echo "== $* =="; }
need() { command -v "$1" >/dev/null 2>&1 || die "missing tool: $1"; }

need stellar; need jq; need curl; need shasum; need rg; need fd
[ -f "$TESTNET_JSON" ] || die "$TESTNET_JSON not found (run from the mainnet-ready worktree)"

[ "$EXECUTE" = 1 ] && echo "MODE: EXECUTE (real mainnet transactions)" || echo "MODE: DRY-RUN (nothing is sent; pass --execute to send)"

# ---------------------------------------------------------------- preflight
step "preflight"
[ -n "${SOURCE:-}" ] || die "SOURCE (stellar identity name) is required"

PASSPHRASE="$MAINNET_PASSPHRASE"
[ "$PASSPHRASE" = "Public Global Stellar Network ; September 2015" ] || die "network passphrase is not mainnet"
# Cross-check the RPC really serves mainnet.
RPC_PASS="$(curl -fsS -X POST "$RPC_URL" -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"getNetwork"}' | jq -r '.result.passphrase')" || die "RPC $RPC_URL unreachable"
[ "$RPC_PASS" = "$MAINNET_PASSPHRASE" ] || die "RPC passphrase mismatch: '$RPC_PASS'"
echo "  network : mainnet ($RPC_URL) OK"

if [[ "$SOURCE" =~ ^G[A-Z2-7]{55}$ ]]; then
  [ "$EXECUTE" = 0 ] || die "--execute needs SOURCE to be an identity name (stellar keys), not a bare public key"
  SOURCE_ADDR="$SOURCE"
else
  SOURCE_ADDR="$(stellar keys address "$SOURCE")" || die "identity '$SOURCE' not found"
fi
BAL="$(curl -fsS "$HORIZON_URL/accounts/$SOURCE_ADDR" 2>/dev/null | jq -r '[.balances[]|select(.asset_type=="native")][0].balance // empty' || true)"
[ -n "$BAL" ] || die "source account $SOURCE_ADDR not funded on mainnet (or Horizon unreachable)"
echo "  source  : $SOURCE_ADDR balance ${BAL} XLM"
awk -v b="$BAL" -v m="$MIN_BALANCE_XLM" 'BEGIN{exit !(b+0>=m+0)}' || die "balance ${BAL} XLM < MIN_BALANCE_XLM ${MIN_BALANCE_XLM}"

# Verifier: must be the post-ceremony one.
find_verifier() {
  [ -d circuits ] || return 0
  local f
  while IFS= read -r f; do
    local v
    v="$(jq -r '.verifier // .verifierId // .verifier_id // .verifierContractId // empty' "$f" 2>/dev/null || true)"
    if [[ "$v" =~ ^C[A-Z2-7]{55}$ ]]; then echo "$v|$f"; return 0; fi
  done < <(fd -HI -t f -d 4 -E node_modules -E build -g '*{ceremony,mainnet}*.json' circuits 2>/dev/null; \
           fd -HI -t f -d 4 -E node_modules -g '*.json' circuits/ceremony circuits/build/ceremony 2>/dev/null || true)
}
if [ -n "${VERIFIER_ID:-}" ]; then
  VERIFIER="$VERIFIER_ID"; VERIFIER_SRC="env VERIFIER_ID"
else
  FOUND="$(find_verifier || true)"
  [ -n "$FOUND" ] || die "no post-ceremony verifier id. Set VERIFIER_ID=C... or provide a ceremony manifest under circuits/ with a 'verifier' field. The testnet verifier (single-party setup) must NEVER be used on mainnet."
  VERIFIER="${FOUND%%|*}"; VERIFIER_SRC="${FOUND#*|}"
fi
[[ "$VERIFIER" =~ ^C[A-Z2-7]{55}$ ]] || die "VERIFIER_ID is not a contract id: $VERIFIER"
TESTNET_VERIFIER="$(jq -r .verifier "$TESTNET_JSON")"
[ "$VERIFIER" != "$TESTNET_VERIFIER" ] || die "verifier equals the testnet verifier (pre-ceremony)"
echo "  verifier: $VERIFIER (from $VERIFIER_SRC)"

# Params.
if [ "$EXECUTE" = 1 ]; then
  [ -n "${ADMIN:-}" ] && [ -n "${TREASURY:-}" ] || die "--execute requires explicit ADMIN and TREASURY"
fi
ADMIN="${ADMIN:-$(jq -r .admin "$TESTNET_JSON")}"
TREASURY="${TREASURY:-$(jq -r .treasury "$TESTNET_JSON")}"
[ "$ADMIN" != "$(jq -r .admin "$TESTNET_JSON")" ] || warn "ADMIN is the testnet admin key (fine for a dry-run only)"
[ "$TREASURY" != "$(jq -r .treasury "$TESTNET_JSON")" ] || warn "TREASURY is the testnet treasury (fine for a dry-run only)"
CREATION_FEE_STROOPS="${CREATION_FEE_STROOPS:-$(jq -r .fees.creationFeeStroops "$TESTNET_JSON")}"
DAILY_FEE_BPS="${DAILY_FEE_BPS:-$(jq -r .fees.dailyFeeBps "$TESTNET_JSON")}"
MAX_DURATION_DAYS="${MAX_DURATION_DAYS:-$(jq -r .fees.maxDurationDays "$TESTNET_JSON")}"
for v in ADMIN TREASURY; do [[ "${!v}" =~ ^G[A-Z2-7]{55}$ ]] || die "$v is not a G... address"; done
echo "  admin   : $ADMIN"
echo "  treasury: $TREASURY"
echo "  fees    : creation=${CREATION_FEE_STROOPS} stroops, daily=${DAILY_FEE_BPS} bps, maxDays=${MAX_DURATION_DAYS}"

# Native XLM SAC on mainnet (derived offline from the passphrase).
TOKEN="$(stellar contract id asset --asset native --rpc-url "$RPC_URL" --network-passphrase "$PASSPHRASE")"
echo "  token   : $TOKEN (native XLM SAC)"

# ---------------------------------------------------------------- wasm
step "wasm artifacts"
FACTORY_WASM="$OUT_DIR/chestzk_factory.wasm"
CHEST_WASM="$OUT_DIR/chestzk_chest_one.wasm"
if [ -z "${WASM_DIR:-}" ]; then
  RUSTV="$(rustc -V | awk '{print $2}')"
  if [ "$(printf '%s\n1.91.0\n' "$RUSTV" | sort -V | head -1)" != "1.91.0" ]; then
    die "rustc $RUSTV < 1.91.0 (soroban-sdk 27.0.6). Run 'rustup update stable' or set WASM_DIR to prebuilt wasm."
  fi
  mkdir -p "$OUT_DIR"
  echo "  \$ stellar contract build --manifest-path contracts/factory/Cargo.toml --out-dir $OUT_DIR"
  stellar contract build --manifest-path contracts/factory/Cargo.toml --out-dir "$OUT_DIR"
  echo "  \$ stellar contract build --manifest-path contracts/chest-one/Cargo.toml --out-dir $OUT_DIR"
  stellar contract build --manifest-path contracts/chest-one/Cargo.toml --out-dir "$OUT_DIR"
fi
[ -f "$FACTORY_WASM" ] || die "missing $FACTORY_WASM"
[ -f "$CHEST_WASM" ]   || die "missing $CHEST_WASM"
FACTORY_HASH="$(shasum -a 256 "$FACTORY_WASM" | awk '{print $1}')"
CHEST_HASH="$(shasum -a 256 "$CHEST_WASM" | awk '{print $1}')"
echo "  factory wasm sha256: $FACTORY_HASH ($(wc -c <"$FACTORY_WASM" | tr -d ' ') bytes)"
echo "  chest-one wasm sha256: $CHEST_HASH ($(wc -c <"$CHEST_WASM" | tr -d ' ') bytes)"
echo "  (a soroban wasm hash is the sha256 of the file; the upload result is re-checked against these)"

NET=(--rpc-url "" --network-passphrase "")
NETQ="--rpc-url $RPC_URL --network-passphrase '$PASSPHRASE'"

# ---------------------------------------------------------------- plan
step "plan"
TOTAL="$(awk -v a=$EST_CHEST_UPLOAD -v b=$EST_FACTORY_UPLOAD -v c=$EST_FACTORY_DEPLOY 'BEGIN{printf "%.2f", a+b+c}')"
echo "  1. upload chest-one wasm   ~${EST_CHEST_UPLOAD} XLM"
echo "  2. upload factory wasm     ~${EST_FACTORY_UPLOAD} XLM"
echo "  3. deploy factory + constructor in ONE tx  ~${EST_FACTORY_DEPLOY} XLM"
echo "  estimated total: ~${TOTAL} XLM (+ inclusion fees; estimates from ops/mainnet-costs)"
echo
echo "  \$ stellar contract upload --wasm $CHEST_WASM --source-account $SOURCE $NETQ"
echo "  \$ stellar contract upload --wasm $FACTORY_WASM --source-account $SOURCE $NETQ"
echo "  \$ stellar contract deploy --wasm-hash $FACTORY_HASH --source-account $SOURCE $NETQ -- \\"
echo "      --admin $ADMIN --treasury $TREASURY --chest_wasm_hash $CHEST_HASH --verifier $VERIFIER \\"
echo "      --token $TOKEN --creation_fee $CREATION_FEE_STROOPS --daily_fee_bps $DAILY_FEE_BPS --max_duration_days $MAX_DURATION_DAYS"

if [ "$EXECUTE" = 0 ]; then
  step "dry-run: building (not sending) the chest-one upload tx to validate flags"
  if stellar contract upload --wasm "$CHEST_WASM" --source-account "$SOURCE_ADDR" "${NET[@]}" --build-only >/dev/null 2>&1; then
    echo "  upload --build-only OK (tx built, not signed, not sent)"
  else
    warn "upload --build-only failed (check source account / RPC); nothing was sent"
  fi
  echo
  echo "DRY-RUN complete. Re-run with --execute (and explicit ADMIN/TREASURY) to send."
  exit 0
fi

# ---------------------------------------------------------------- execute
[ ! -f "$OUT_JSON" ] || die "$OUT_JSON already exists; move it away to redeploy"
LOG="$(mktemp -d)"

step "1/3 upload chest-one"
GOT_CHEST="$(stellar contract upload --wasm "$CHEST_WASM" --source-account "$SOURCE" "${NET[@]}" 2> >(tee "$LOG/up1.err" >&2) | tail -1)"
[ "$GOT_CHEST" = "$CHEST_HASH" ] || die "uploaded chest hash $GOT_CHEST != local $CHEST_HASH (STOP: do not continue)"
TX_CHEST="$(rg -o 'ransaction hash is ([0-9a-f]{64})' -r '$1' "$LOG/up1.err" | tail -1 || true)"

step "2/3 upload factory"
GOT_FACTORY="$(stellar contract upload --wasm "$FACTORY_WASM" --source-account "$SOURCE" "${NET[@]}" 2> >(tee "$LOG/up2.err" >&2) | tail -1)"
[ "$GOT_FACTORY" = "$FACTORY_HASH" ] || die "uploaded factory hash $GOT_FACTORY != local $FACTORY_HASH (STOP)"
TX_FACTORY_UP="$(rg -o 'ransaction hash is ([0-9a-f]{64})' -r '$1' "$LOG/up2.err" | tail -1 || true)"

step "3/3 deploy factory with constructor"
FACTORY_ID="$(stellar contract deploy --wasm-hash "$FACTORY_HASH" --source-account "$SOURCE" "${NET[@]}" -- \
  --admin "$ADMIN" --treasury "$TREASURY" --chest_wasm_hash "$CHEST_HASH" --verifier "$VERIFIER" \
  --token "$TOKEN" --creation_fee "$CREATION_FEE_STROOPS" --daily_fee_bps "$DAILY_FEE_BPS" \
  --max_duration_days "$MAX_DURATION_DAYS" 2> >(tee "$LOG/dep.err" >&2) | tail -1)"
[[ "$FACTORY_ID" =~ ^C[A-Z2-7]{55}$ ]] || die "unexpected deploy output: $FACTORY_ID"
TX_DEPLOY="$(rg -o 'ransaction hash is ([0-9a-f]{64})' -r '$1' "$LOG/dep.err" | tail -1 || true)"

jq -n \
  --arg passphrase "$PASSPHRASE" --arg factory "$FACTORY_ID" --arg chest "$CHEST_HASH" \
  --arg fwasm "$FACTORY_HASH" --arg verifier "$VERIFIER" --arg token "$TOKEN" \
  --arg admin "$ADMIN" --arg treasury "$TREASURY" --arg fee "$CREATION_FEE_STROOPS" \
  --argjson bps "$DAILY_FEE_BPS" --argjson days "$MAX_DURATION_DAYS" \
  --arg at "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --arg rpc "$RPC_URL" \
  --arg t1 "$TX_CHEST" --arg t2 "$TX_FACTORY_UP" --arg t3 "$TX_DEPLOY" '{
    network: "mainnet", passphrase: $passphrase, rpcUrl: $rpc,
    factory: $factory, chestWasmHash: $chest, factoryWasmHash: $fwasm,
    verifier: $verifier, token: $token, admin: $admin, treasury: $treasury,
    fees: { creationFeeStroops: $fee, dailyFeeBps: $bps, maxDurationDays: $days },
    deployedAt: $at,
    txs: { chestUpload: $t1, factoryUpload: $t2, factoryDeploy: $t3 }
  }' > "$OUT_JSON"
echo; echo "wrote $OUT_JSON"; bat -p "$OUT_JSON" 2>/dev/null || jq . "$OUT_JSON"
echo "next: node scripts/mainnet/verify-deployment.mjs"
