#!/usr/bin/env bash
# Deploy and drive the owner's Cleara and Talos contracts on testnets. Uses the same cast/forge commands on a live
# chain or on a local fork, so a run can be rehearsed first.
#
#   origins/origins.sh deploy-cleara                      Sepolia: MockERC20 + SettlementAdapterV2
#   origins/origins.sh deploy-talos                       Base Sepolia: TestUsdc + TalosSagaVault
#   origins/origins.sh cleara-settle  <label> [amount]    drive one REAL Cleara settlement (emits SettlementExecuted)
#   origins/origins.sh talos-unwind   <label> [mode]      drive one REAL Talos saga (mode: recovered | rolledback)
#   origins/origins.sh status                             print recorded addresses and their on-chain code sizes
#
# Environment (defaults in brackets):
#   SEPOLIA_RPC [public]  BASE_SEPOLIA_RPC [public]
#   ACCOUNT [wrackline]               keystore of the deployer. It is also admin, debtor, Talos agent and relayer.
#   SIGNER_ACCOUNT [wrackline-signer] keystore of Cleara's authorizationSigner. Holds no funds, only signs.
#   PASSWORD_FILE                     keystore password file
#   CREDITOR                          Cleara creditor (must differ from the debtor)
#   DEPLOY_FILE [origins/deployments/live.env]   where addresses are recorded
#
# A key is never read into a variable or printed. cast reads the keystore itself.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
SEPOLIA_RPC="${SEPOLIA_RPC:-https://ethereum-sepolia-rpc.publicnode.com}"
BASE_SEPOLIA_RPC="${BASE_SEPOLIA_RPC:-https://sepolia.base.org}"
ACCOUNT="${ACCOUNT:-wrackline}"
SIGNER_ACCOUNT="${SIGNER_ACCOUNT:-wrackline-signer}"
PASSWORD_FILE="${PASSWORD_FILE:?set PASSWORD_FILE to the keystore password file}"
DEPLOY_FILE="${DEPLOY_FILE:-$ROOT/deployments/live.env}"
CAST_TIMEOUT="${CAST_TIMEOUT:-60}"
mkdir -p "$(dirname "$DEPLOY_FILE")"; touch "$DEPLOY_FILE"

command -v forge >/dev/null && command -v cast >/dev/null || { echo "need forge and cast" >&2; exit 2; }

auth=(--account "$ACCOUNT" --password-file "$PASSWORD_FILE")
sauth=(--account "$SIGNER_ACCOUNT" --password-file "$PASSWORD_FILE")
ME="$(cast wallet address "${auth[@]}")"
SIGNER="$(cast wallet address "${sauth[@]}")"
CREDITOR="${CREDITOR:?set CREDITOR to a funded-or-not address that is not the deployer}"
[ "${CREDITOR,,}" != "${ME,,}" ] || { echo "CREDITOR must differ from the debtor (the deployer)" >&2; exit 2; }
[ "${SIGNER,,}" != "${ME,,}" ] || { echo "Cleara requires admin != signer" >&2; exit 2; }

get() { grep -E "^$1=" "$DEPLOY_FILE" | tail -1 | cut -d= -f2-; }
put() {
  local k; k="$(echo "$1" | tr -c 'A-Za-z0-9_\n' '_')"   # a shell variable name cannot contain a hyphen
  grep -vE "^${k}=" "$DEPLOY_FILE" > "$DEPLOY_FILE.tmp" || true; echo "${k}=$2" >> "$DEPLOY_FILE.tmp"; mv "$DEPLOY_FILE.tmp" "$DEPLOY_FILE"
}
need() { local v; v="$(get "$1")"; [ -n "$v" ] || { echo "$1 not recorded in $DEPLOY_FILE. Run the deploy step first." >&2; exit 1; }; echo "$v"; }
log() { printf '%s\n' "$*" >&2; }

# send <rpc> <to> <sig> [args...] -> prints the tx hash, fails unless the receipt status is 1
send() {
  local rpc="$1"; shift
  local out; out="$(timeout "$CAST_TIMEOUT" cast send --rpc-url "$rpc" "${auth[@]}" --json "$@")" || { echo "cast send failed: $*" >&2; exit 1; }
  local st h; st="$(echo "$out" | python3 -c 'import json,sys;print(json.load(sys.stdin)["status"])')"; h="$(echo "$out" | python3 -c 'import json,sys;print(json.load(sys.stdin)["transactionHash"])')"
  case "$st" in 1|0x1|"1 (success)") ;; *) echo "tx $h did not succeed (status $st)" >&2; exit 1 ;; esac
  echo "$h"
}
call() { timeout "$CAST_TIMEOUT" cast call "$@"; }

# deploy <profile> <rpc> <path:Name> [constructor args...] -> prints "address txhash"
deploy() {
  local profile="$1" rpc="$2" target="$3"; shift 3
  local args=(); [ $# -gt 0 ] && args=(--constructor-args "$@")
  local out; out="$(FOUNDRY_PROFILE="$profile" timeout 300 forge create --root "$ROOT" --rpc-url "$rpc" "${auth[@]}" --broadcast --json "$target" "${args[@]}" 2>/dev/null)" \
    || { echo "forge create failed for $target" >&2; exit 1; }
  # forge create --json prints a pretty-printed multi-line object, so parse all of stdout, not one line.
  echo "$out" | python3 -c 'import json,sys;d=json.loads(sys.stdin.read());print(d["deployedTo"],d["transactionHash"])'
}
record() { printf '| %s | %s | %s | %s |\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" "$2" "$3" >> "$ROOT/deployments/txlog.md"; }
[ -f "$ROOT/deployments/txlog.md" ] || printf '| time (UTC) | what | chain | tx / address |\n|---|---|---|---|\n' > "$ROOT/deployments/txlog.md"

cmd="${1:-}"; shift || true
case "$cmd" in

deploy-cleara)
  "$ROOT/build.sh" >/dev/null
  log "deployer/admin/debtor: $ME   signer: $SIGNER   creditor: $CREDITOR"
  read -r token ttx < <(deploy cleara "$SEPOLIA_RPC" vendor/cleara/MockERC20.sol:MockERC20)
  log "Cleara MockERC20            $token  ($ttx)"
  read -r adapter atx < <(deploy cleara "$SEPOLIA_RPC" vendor/cleara/SettlementAdapterV2.sol:SettlementAdapterV2 "$ME" "$SIGNER" "$token")
  log "Cleara SettlementAdapterV2  $adapter  ($atx)"
  [ "$(call "$adapter" 'authorizationAdmin()(address)' --rpc-url "$SEPOLIA_RPC")" = "$(cast to-check-sum-address "$ME")" ] || { echo "admin readback mismatch" >&2; exit 1; }
  [ "$(call "$adapter" 'authorizationSigner()(address)' --rpc-url "$SEPOLIA_RPC")" = "$(cast to-check-sum-address "$SIGNER")" ] || { echo "signer readback mismatch" >&2; exit 1; }
  [ "$(call "$adapter" 'supportedToken()(address)' --rpc-url "$SEPOLIA_RPC")" = "$(cast to-check-sum-address "$token")" ] || { echo "token readback mismatch" >&2; exit 1; }
  put CLEARA_TOKEN "$token"; put CLEARA_ADAPTER "$adapter"; put CLEARA_ADAPTER_TX "$atx"
  record "Cleara MockERC20" "sepolia" "$token $ttx"; record "Cleara SettlementAdapterV2" "sepolia" "$adapter $atx"
  echo "CLEARA_ADAPTER=$adapter"
  ;;

deploy-talos)
  "$ROOT/build.sh" >/dev/null
  read -r usdc utx < <(deploy talos "$BASE_SEPOLIA_RPC" vendor/talos/TestUsdc.sol:TestUsdc)
  log "Talos TestUsdc          $usdc  ($utx)"
  read -r vault vtx < <(deploy talos "$BASE_SEPOLIA_RPC" vendor/talos/TalosSagaVault.sol:TalosSagaVault)
  log "Talos TalosSagaVault    $vault  ($vtx)"
  [ "$(call "$vault" 'owner()(address)' --rpc-url "$BASE_SEPOLIA_RPC")" = "$(cast to-check-sum-address "$ME")" ] || { echo "owner readback mismatch" >&2; exit 1; }
  [ "$(call "$vault" 'isRelayer(address)(bool)' "$ME" --rpc-url "$BASE_SEPOLIA_RPC")" = "true" ] || { echo "deployer is not relayer" >&2; exit 1; }
  put TALOS_TOKEN "$usdc"; put TALOS_VAULT "$vault"; put TALOS_VAULT_TX "$vtx"
  record "Talos TestUsdc" "base-sepolia" "$usdc $utx"; record "Talos TalosSagaVault" "base-sepolia" "$vault $vtx"
  echo "TALOS_VAULT=$vault"
  ;;

cleara-settle)
  label="${1:?label required}"; amount="${2:-340000000000000000000000}"   # default 340,000 x 1e18, Cleara's demo figure
  adapter="$(need CLEARA_ADAPTER)"; token="$(need CLEARA_TOKEN)"
  obligation="$(cast keccak "wrackline-cleara-$label")"
  settlement="$(cast keccak "settlement-$label")"; residual="$(cast keccak "residual-$label")"; asset="$(cast keccak "USD")"
  exp=$(( $(date +%s) + 86400 ))
  tuple_sig='authorizationDigest(bytes32,bytes32,bytes32,address,address,bytes32,address,uint256,uint64)(bytes32)'
  digest="$(call "$adapter" "$tuple_sig" "$obligation" "$settlement" "$residual" "$ME" "$CREDITOR" "$asset" "$token" "$amount" "$exp" --rpc-url "$SEPOLIA_RPC")"
  sig="$(cast wallet sign --no-hash "${sauth[@]}" "$digest")"
  log "obligationId (the commitment KEY): $obligation"
  h1="$(send "$SEPOLIA_RPC" "$adapter" 'authorizeSettlement(bytes32,bytes32,bytes32,address,address,bytes32,address,uint256,uint64,bytes)' "$obligation" "$settlement" "$residual" "$ME" "$CREDITOR" "$asset" "$token" "$amount" "$exp" "$sig")"
  log "authorizeSettlement   $h1"
  h2="$(send "$SEPOLIA_RPC" "$token" 'mint(address,uint256)' "$ME" "$amount")"; log "mint                  $h2"
  h3="$(send "$SEPOLIA_RPC" "$token" 'approve(address,uint256)' "$adapter" "$amount")"; log "approve               $h3"
  echo "OBLIGATION_KEY=$obligation"
  echo "ORIGIN_CONTRACT=$adapter"
  echo "ORIGIN_CHAIN_ID=11155111"
  if [ "${DRY_STOP_BEFORE_EVENT:-0}" = "1" ]; then log "stopping before executeSettlement (DRY_STOP_BEFORE_EVENT=1)"; exit 0; fi
  h4="$(send "$SEPOLIA_RPC" "$adapter" 'executeSettlement(bytes32)' "$obligation")"
  log "executeSettlement     $h4   <- the REAL SettlementExecuted event is in this tx"
  put "CLEARA_${label}_TX" "$h4"; record "Cleara executeSettlement [$label]" "sepolia" "$h4"
  echo "ORIGIN_TX=$h4"
  ;;

talos-unwind)
  label="${1:?label required}"; mode="${2:-recovered}"
  vault="$(need TALOS_VAULT)"; usdc="$(need TALOS_TOKEN)"
  saga="$(cast keccak "wrackline-talos-$label")"
  case "$mode" in
    recovered)  collateral=300000000; forward=180000000; fee=6000000 ;;   # Talos' own documented 300 / 180 / 6 figures
    rolledback) collateral=50000000;  forward=0;         fee=0 ;;
    *) echo "mode must be recovered or rolledback" >&2; exit 2 ;;
  esac
  remaining=$(( collateral - forward - fee ))
  log "sagaId (the commitment KEY): $saga   mode: $mode   unwinds: $remaining"
  h="$(send "$BASE_SEPOLIA_RPC" "$usdc" 'mint(address,uint256)' "$ME" "$collateral")"; log "mint                  $h"
  h="$(send "$BASE_SEPOLIA_RPC" "$usdc" 'approve(address,uint256)' "$vault" "$collateral")"; log "approve               $h"
  h="$(send "$BASE_SEPOLIA_RPC" "$vault" 'initiateSagaWithCovenant(bytes32,bytes32,address,uint256,uint256,address,address,address)' "$saga" "$(cast keccak "covenant-$label")" "$usdc" "$collateral" 3600 "$ME" 0x0000000000000000000000000000000000000F0A 0x0000000000000000000000000000000000000FEE)"; log "initiateSaga          $h"
  echo "SAGA_KEY=$saga"; echo "ORIGIN_CONTRACT=$vault"; echo "ORIGIN_CHAIN_ID=84532"
  if [ "${DRY_STOP_BEFORE_EVENT:-0}" = "1" ]; then log "stopping before the rollback (DRY_STOP_BEFORE_EVENT=1)"; exit 0; fi
  h="$(send "$BASE_SEPOLIA_RPC" "$vault" 'dispatchSaga(bytes32)' "$saga")"; log "dispatchSaga          $h"
  if [ "$forward$fee" != "00" ]; then
    h="$(send "$BASE_SEPOLIA_RPC" "$vault" 'executeForwardEffect(bytes32,uint256,uint256,bytes32)' "$saga" "$forward" "$fee" "$(cast keccak "evidence-$label")")"; log "executeForwardEffect  $h"
  fi
  h="$(send "$BASE_SEPOLIA_RPC" "$vault" 'triggerRollbackByCommittedRoute(bytes32,uint256,string)' "$saga" "$remaining" "dependent leg failure")"
  log "triggerRollback       $h   <- the REAL $( [ "$mode" = recovered ] && echo SagaRecovered || echo SagaRolledBack ) event is in this tx"
  put "TALOS_${label}_TX" "$h"; record "Talos rollback [$label, $mode]" "base-sepolia" "$h"
  echo "ORIGIN_TX=$h"
  ;;

status)
  echo "recorded in $DEPLOY_FILE:"; sed 's/^/  /' "$DEPLOY_FILE"
  for pair in "CLEARA_ADAPTER|$SEPOLIA_RPC" "CLEARA_TOKEN|$SEPOLIA_RPC" "TALOS_VAULT|$BASE_SEPOLIA_RPC" "TALOS_TOKEN|$BASE_SEPOLIA_RPC"; do
    k="${pair%%|*}"; r="${pair##*|}"; a="$(get "$k")"; [ -n "$a" ] || continue
    c="$(timeout 30 cast code "$a" --rpc-url "$r" 2>/dev/null || true)"; echo "  $k $a code bytes: $(( (${#c}-2)/2 ))"
  done
  ;;

*) sed -n 2,20p "$0"; exit 2 ;;
esac
