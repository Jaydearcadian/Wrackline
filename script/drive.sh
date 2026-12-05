#!/usr/bin/env bash
# Drive Wrackline's own origin contracts on the testnets, so the release watch has real events to hear.
#
#   script/drive.sh deploy-origins                     TestUSD + SettlementDesk (Sepolia), TestUSD + SagaDesk (Base Sepolia)
#   script/drive.sh settle    <label> [amount]          SettlementDesk.settle on Sepolia: emits SettlementExecuted
#   script/drive.sh saga-open <label> [amount]          SagaDesk.open on Base Sepolia (escrows TestUSD)
#   script/drive.sh saga-end  <label> recovered|rolledback [reason]   ends the saga: emits SagaRecovered or SagaRolledBack
#   script/drive.sh ids       <label>                   prints the obligation id and saga id the deployer gets for <label>
#   script/drive.sh status                              prints the recorded addresses and their code sizes
#
# Amounts are TestUSD base units (6 decimals); default 1000000 (1 tUSD). The deployer is the debtor and the agent.
#
# Environment (defaults in brackets):
#   RPC_SEPOLIA, RPC_BASE_SEPOLIA [public]   (aliases SEPOLIA_RPC, BASE_SEPOLIA_RPC, WRACKLINE_RPC_*)
#   ACCOUNT [wrackline]   keystore of the deployer
#   PASSWORD_FILE         its password file: outside the repository, mode 600 or 400
#   CREDITOR              who a settlement pays (must differ from the deployer). settle only.
#   DEPLOY_FILE [deployments/origins.env]   where addresses are recorded
#   CAST_TIMEOUT [60] reads   SEND_TIMEOUT [90] broadcast   RECEIPT_TIMEOUT [300] mining   FORGE_TIMEOUT [600] deploys
#
# Safety: before anything is signed, the RPC must report the expected chain id and the target must have code. Keys are
# never read into a variable or printed; cast reads the keystore itself. Every transaction is sent with --async and its
# hash printed before the receipt wait; a wait that times out exits 3 with the hash, because it may still mine.
# Exit status: 0 ok, 1 failed check or transaction, 2 usage or setup error, 3 sent but outcome unknown.

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=lib/common.sh
source "$ROOT/script/lib/common.sh"

usage() { awk 'NR > 1 && !/^#/ { exit } NR > 1' "$0"; exit 2; }
CMD="${1:-}"; [ -n "$CMD" ] || usage

set -euo pipefail
umask 077
wl_require_bash
wl_need cast forge || exit 2
wl_resolve_rpcs || exit 2
ACCOUNT="${ACCOUNT:-wrackline}"
DEPLOY_FILE="${DEPLOY_FILE:-$ROOT/deployments/origins.env}"
CAST_TIMEOUT="${CAST_TIMEOUT:-60}"; SEND_TIMEOUT="${SEND_TIMEOUT:-90}"; RECEIPT_TIMEOUT="${RECEIPT_TIMEOUT:-300}"; FORGE_TIMEOUT="${FORGE_TIMEOUT:-600}"
wl_timeout_init
CAST_BIN="$(type -P cast)"; FORGE_BIN="$(type -P forge)"
cast() { wl_timeout "$CAST_TIMEOUT" "$CAST_BIN" "$@"; }
log() { printf '%s\n' "$*" >&2; }

get() { [ -f "$DEPLOY_FILE" ] || return 0; grep -E "^$1=" "$DEPLOY_FILE" | tail -1 | cut -d= -f2- || true; }
put() {
  mkdir -p "$(dirname "$DEPLOY_FILE")"; touch "$DEPLOY_FILE"
  { grep -vE "^$1=" "$DEPLOY_FILE" || true; printf '%s=%s\n' "$1" "$2"; } > "$DEPLOY_FILE.tmp"
  mv "$DEPLOY_FILE.tmp" "$DEPLOY_FILE"
}
need() { local v; v="$(get "$1")"; [ -n "$v" ] || { echo "$1 not recorded in $DEPLOY_FILE. Run deploy-origins first." >&2; exit 1; }; printf '%s\n' "$v"; }
need_code() {
  local c; c="$(cast code "$2" --rpc-url "$1")" || { echo "could not read code at $2 ($3)" >&2; exit 1; }
  [ "${#c}" -gt 2 ] || { echo "no code at $2 ($3) on this chain: wrong chain or address. Nothing was signed." >&2; exit 1; }
}
need_label() { wl_is_label "$1" || { echo "label must be 1-64 characters of A-Z a-z 0-9 . _ - (got '$1')" >&2; exit 2; }; }
need_amount() { wl_is_uint "$1" && [ "$1" -gt 0 ] && [ "$1" -le 10000000000 ] || { echo "amount must be 1..10000000000 base units (got '$1')" >&2; exit 2; }; }
label32() { cast format-bytes32-string "$1"; }

setup_deployer() {
  PASSWORD_FILE="${PASSWORD_FILE:?set PASSWORD_FILE to the deployer keystore password file}"
  wl_check_secret_file PASSWORD_FILE "$PASSWORD_FILE" "$ROOT" || exit 2
  auth=(--account "$ACCOUNT" --password-file "$PASSWORD_FILE")
  ME="$(cast wallet address "${auth[@]}")"
}

# send <rpc> <to> <sig> [args...] -> prints the tx hash; fails unless the receipt status is success.
send() {
  local rpc="$1"; shift
  local out rc=0 h st try
  # Public RPCs are load-balanced: right after a receipt, the node that answers the next nonce query can lag and hand
  # out the nonce just used ("nonce too low"), or estimate gas against state from before the last receipt. Nothing
  # was broadcast in either case, so waiting and retrying is safe.
  for try in 1 2 3 4; do
    rc=0; out="$(wl_timeout "$SEND_TIMEOUT" "$CAST_BIN" send --async --rpc-url "$rpc" "${auth[@]}" "$@" 2>&1)" || rc=$?
    [ "$rc" -ne 0 ] && printf '%s' "$out" | grep -qiE 'nonce too low|replacement transaction underpriced|failed to estimate gas' && { sleep 4; continue; }
    break
  done
  if [ "$rc" -ne 0 ]; then
    if wl_timed_out "$rc"; then echo "cast send timed out after ${SEND_TIMEOUT}s: $2. It may have been broadcast; check before re-running." >&2; exit 3; fi
    echo "cast send failed: $2" >&2; exit 1
  fi
  h="$(printf '%s\n' "$out" | tail -n 1 | tr -d '[:space:]')"
  wl_is_hash "$h" || { echo "cast send returned no transaction hash" >&2; exit 1; }
  log "sent $h ($2)"
  rc=0; st="$(wl_timeout "$RECEIPT_TIMEOUT" "$CAST_BIN" receipt "$h" status --rpc-url "$rpc")" || rc=$?
  if [ "$rc" -ne 0 ]; then echo "TIMEOUT or read error: $h was broadcast but has no receipt yet. Check it before re-running." >&2; exit 3; fi
  case "$st" in 1|0x1|true|"1 (success)") ;; *) echo "tx $h did not succeed (status $st)" >&2; exit 1 ;; esac
  printf '%s\n' "$h"
}

# deploy <rpc> <path:Name> -> prints the address (read back: it must have code).
deploy() {
  local rpc="$1" target="$2" out rc=0 addr
  out="$(wl_timeout "$FORGE_TIMEOUT" "$FORGE_BIN" create --broadcast --rpc-url "$rpc" "${auth[@]}" "$target")" || rc=$?
  [ "$rc" -eq 0 ] || { printf '%s\n' "$out" >&2; echo "forge create failed: $target" >&2; exit 1; }
  addr="$(printf '%s\n' "$out" | sed -n 's/^Deployed to: \(0x[0-9a-fA-F]\{40\}\).*/\1/p' | head -n 1)"
  wl_is_addr "$addr" || { echo "no address in forge output for $target" >&2; exit 1; }
  local i; for i in 1 2 3 4 5; do c="$(cast code "$addr" --rpc-url "$rpc" 2>/dev/null || true)"; [ "${#c}" -gt 2 ] && break; sleep 3; done
  [ "${#c}" -gt 2 ] || { echo "READBACK FAILED: no code at $addr ($target)" >&2; exit 1; }
  printf '%s\n' "$addr"
}

case "$CMD" in
  status)
    for k in SEPOLIA_TEST_USD SETTLEMENT_DESK BASE_TEST_USD SAGA_DESK; do
      v="$(get "$k")"; rpc="$RPC_BASE_SEPOLIA"; case "$k" in SEPOLIA_*|SETTLEMENT_*) rpc="$RPC_SEPOLIA" ;; esac
      if [ -n "$v" ]; then c="$(cast code "$v" --rpc-url "$rpc" 2>/dev/null || echo 0x)"; printf '%-17s %s  code %s bytes\n' "$k" "$v" "$(( (${#c} - 2) / 2 ))"; else printf '%-17s (not recorded)\n' "$k"; fi
    done ;;
  ids)
    need_label "${2:-}"; setup_deployer
    if [ -n "${CREDITOR:-}" ]; then
      printf 'obligationId %s  (you pay %s in TestUSD)\n' "$(cast call "$(need SETTLEMENT_DESK)" 'obligationIdOf(address,address,address,bytes32)(bytes32)' "$ME" "$CREDITOR" "$(need SEPOLIA_TEST_USD)" "$(label32 "$2")" --rpc-url "$RPC_SEPOLIA")" "$CREDITOR"
    else
      printf 'obligationId (set CREDITOR: the id binds the debtor, creditor, token and label)\n'
    fi
    printf 'sagaId       %s\n' "$(cast call "$(need SAGA_DESK)" 'sagaIdOf(address,bytes32)(bytes32)' "$ME" "$(label32 "$2")" --rpc-url "$RPC_BASE_SEPOLIA")" ;;
  deploy-origins)
    setup_deployer
    wl_expect_chain "$RPC_SEPOLIA" 11155111 RPC_SEPOLIA || exit 1
    wl_expect_chain "$RPC_BASE_SEPOLIA" 84532 RPC_BASE_SEPOLIA || exit 1
    [ -z "$(get SETTLEMENT_DESK)" ] || [ "${FORCE:-0}" = 1 ] || { echo "origins already recorded in $DEPLOY_FILE; FORCE=1 deploys new ones" >&2; exit 1; }
    put SEPOLIA_TEST_USD "$(deploy "$RPC_SEPOLIA" src/origins/TestUSD.sol:TestUSD)"
    put SETTLEMENT_DESK "$(deploy "$RPC_SEPOLIA" src/origins/SettlementDesk.sol:SettlementDesk)"
    put BASE_TEST_USD "$(deploy "$RPC_BASE_SEPOLIA" src/origins/TestUSD.sol:TestUSD)"
    put SAGA_DESK "$(deploy "$RPC_BASE_SEPOLIA" src/origins/SagaDesk.sol:SagaDesk)"
    put DEPLOYER "$ME"
    cat "$DEPLOY_FILE" ;;
  settle)
    need_label "${2:-}"; AMOUNT="${3:-1000000}"; need_amount "$AMOUNT"; setup_deployer
    CREDITOR="${CREDITOR:?set CREDITOR to the address the settlement pays}"
    wl_is_addr "$CREDITOR" || { echo "CREDITOR is not an address" >&2; exit 2; }
    [ "$(wl_lc "$CREDITOR")" != "$(wl_lc "$ME")" ] || { echo "CREDITOR must differ from the debtor (the deployer)" >&2; exit 2; }
    wl_expect_chain "$RPC_SEPOLIA" 11155111 RPC_SEPOLIA || exit 1
    DESK="$(need SETTLEMENT_DESK)"; TOKEN="$(need SEPOLIA_TEST_USD)"
    need_code "$RPC_SEPOLIA" "$DESK" SettlementDesk; need_code "$RPC_SEPOLIA" "$TOKEN" TestUSD
    L="$(label32 "$2")"
    ID="$(cast call "$DESK" 'obligationIdOf(address,address,address,bytes32)(bytes32)' "$ME" "$CREDITOR" "$TOKEN" "$L" --rpc-url "$RPC_SEPOLIA")"
    [ "$(cast call "$DESK" 'settledAt(bytes32)(uint256)' "$ID" --rpc-url "$RPC_SEPOLIA" | cut -d' ' -f1)" = 0 ] || { echo "obligation $2 ($ID) is already settled" >&2; exit 1; }
    log "obligation id $ID"
    send "$RPC_SEPOLIA" "$TOKEN" 'mint(address,uint256)' "$ME" "$AMOUNT" >/dev/null
    send "$RPC_SEPOLIA" "$TOKEN" 'approve(address,uint256)' "$DESK" "$AMOUNT" >/dev/null
    H="$(send "$RPC_SEPOLIA" "$DESK" 'settle(bytes32,address,address,uint256)' "$L" "$CREDITOR" "$TOKEN" "$AMOUNT")"
    printf 'OBLIGATION_ID=%s\nORIGIN_CONTRACT=%s\nORIGIN_CHAIN_ID=11155111\nORIGIN_TX=%s\n' "$ID" "$DESK" "$H" ;;
  saga-open)
    need_label "${2:-}"; AMOUNT="${3:-1000000}"; need_amount "$AMOUNT"; setup_deployer
    wl_expect_chain "$RPC_BASE_SEPOLIA" 84532 RPC_BASE_SEPOLIA || exit 1
    SAGA="$(need SAGA_DESK)"; TOKEN="$(need BASE_TEST_USD)"
    need_code "$RPC_BASE_SEPOLIA" "$SAGA" SagaDesk; need_code "$RPC_BASE_SEPOLIA" "$TOKEN" TestUSD
    L="$(label32 "$2")"
    ID="$(cast call "$SAGA" 'sagaIdOf(address,bytes32)(bytes32)' "$ME" "$L" --rpc-url "$RPC_BASE_SEPOLIA")"
    send "$RPC_BASE_SEPOLIA" "$TOKEN" 'mint(address,uint256)' "$ME" "$AMOUNT" >/dev/null
    send "$RPC_BASE_SEPOLIA" "$TOKEN" 'approve(address,uint256)' "$SAGA" "$AMOUNT" >/dev/null
    H="$(send "$RPC_BASE_SEPOLIA" "$SAGA" 'open(bytes32,address,uint128,uint64)' "$L" "$TOKEN" "$AMOUNT" "${SAGA_TIMEOUT:-86400}")"
    printf 'SAGA_ID=%s\nOPEN_TX=%s\n' "$ID" "$H" ;;
  saga-end)
    need_label "${2:-}"; OUTCOME="${3:-}"; REASON="${4:-recorded by script/drive.sh}"; setup_deployer
    case "$OUTCOME" in recovered) FN='recover(bytes32,string)' ;; rolledback) FN='rollBack(bytes32,string)' ;; *) echo "outcome must be recovered or rolledback" >&2; exit 2 ;; esac
    [ "${#REASON}" -le 256 ] || { echo "reason longer than 256 characters" >&2; exit 2; }
    wl_expect_chain "$RPC_BASE_SEPOLIA" 84532 RPC_BASE_SEPOLIA || exit 1
    SAGA="$(need SAGA_DESK)"; need_code "$RPC_BASE_SEPOLIA" "$SAGA" SagaDesk
    ID="$(cast call "$SAGA" 'sagaIdOf(address,bytes32)(bytes32)' "$ME" "$(label32 "$2")" --rpc-url "$RPC_BASE_SEPOLIA")"
    H="$(send "$RPC_BASE_SEPOLIA" "$SAGA" "$FN" "$ID" "$REASON")"
    printf 'SAGA_ID=%s\nORIGIN_CONTRACT=%s\nORIGIN_CHAIN_ID=84532\nORIGIN_TX=%s\n' "$ID" "$SAGA" "$H" ;;
  *) usage ;;
esac
