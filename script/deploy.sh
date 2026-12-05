#!/usr/bin/env bash
# Deploy your own breaker, detection or clearing stack. The same commands produced the live runs in docs/EVIDENCE.md
# (Runs G, H and I). Every immutable that matters is READ BACK from the chain before an address is recorded, and the
# script stops at the first mismatch.
#
#   script/deploy.sh breaker      GuardianController (Sepolia), BreakerWatch (Lasna), BreakerReceiver + FreezableVault (Base Sepolia)
#   script/deploy.sh detection    MetricEmitter (Sepolia, demo), DetectionWatch (Lasna), BreakerReceiver + FreezableVault (Base Sepolia)
#   script/deploy.sh clearing     ObligationLedger + SettlementVault (Base Sepolia), ClearingEngine (Lasna), then
#                                 ledger.bindVault(vault) (Base Sepolia, one-shot, after the vault)
#
# Signing. Either:
#   ACCOUNT=<foundry keystore name> PASSWORD_FILE=<file>      a keystore (cast wallet import ...). Recommended.
#   LOCAL_ANVIL=1                                            anvil's well-known dev key, for a local anvil ONLY. Before
#                                                           anything is signed, every one of the three RPCs must
#     1. be exactly http://127.0.0.1, http://localhost or http://[::1], with an optional :port (1-65535) and an optional
#        trailing "/", and nothing else: no user or password, path, query or other host;
#     2. answer web3_clientVersion with "anvil/...";
#     3. report chain id 31337 (anvil's default; start a fork with `anvil --fork-url <url> --chain-id 31337`), or
#        LOCAL_ANVIL_CHAIN_ID if you set it (the same id is then required on all three RPCs).
#   Check 1 runs on all three URLs before any request is made. In this mode check 3 replaces the real-network chain-id
#   check (11155111, 84532, 5318007) that keystore signing gets. There is no dev-account history or nonce check: on a
#   fork that account carries the forked chain's real history, so it cannot tell a fork from the real network.
# A raw private key is never accepted.
#
# Networks (defaults are the public endpoints): RPC_SEPOLIA, RPC_BASE_SEPOLIA, RPC_LASNA. The older SEPOLIA_RPC,
# BASE_SEPOLIA_RPC, LASNA_RPC and the SDK's WRACKLINE_RPC_* are accepted as aliases; two names set to different URLs
# are refused. The endpoints in use are printed with any path or key removed.
#
# Password file: PASSWORD_FILE must be outside the repository with mode 600 or 400. Files are written with umask 077.
#
# Record and resume. The record is built in <stack>.env.partial (each write is a temp file + mv) and renamed to
# <stack>.env only when every read-back has passed. Nothing is truncated at start:
#   - an existing <stack>.env is refused unless FORCE=1 (it is replaced only when the new run completes);
#   - an existing <stack>.env.partial (an earlier run that failed) is refused unless RESUME=1. With RESUME=1, every
#     component recorded there is read back again with the same parameters and reused instead of redeployed and
#     refunded. A changed parameter, deployer or chain refuses the resume.
# Timeouts: SEND_TIMEOUT [90] per broadcast, RECEIPT_TIMEOUT [300] per receipt, FORGE_TIMEOUT [600] per deploy,
# CAST_TIMEOUT [60] per read. A broadcast whose outcome is unknown exits 3 with its hash: check it before resuming.
# Exit status: 0 recorded, 1 failed check or transaction, 2 usage or setup error, 3 sent but outcome unknown.
#
# Options (all optional; defaults in brackets):
#   breaker/detection: GUARDIAN [deployer]  UNFREEZE_DELAY [3600, 600..2592000]  SCOPE_LABEL [<stack>.vault.base]
#                      TOKEN [BASE_TEST_USD from deployments/origins.env]  WATCH_FUNDING [0.5ether]  RECEIVER_FUNDING [0.002ether]
#   detection:         METRIC_EMITTER [deploy the demo MetricEmitter]  METRIC_EVENT ["Withdrawal(address,uint256)"]
#                      PER_EVENT_CAP [1000000]  CUMULATIVE_CAP [0]  WINDOW_SECONDS [0, at most 31536000 with a cap]
#                      The demo MetricEmitter is owner-only (audit C-09): only the deployer (this account) can emit.
#   clearing:          CLEARER [deployer]  MAX_OBLIGATIONS [16, 1..32]  MAX_PARTICIPANTS [8, 2..8; the ledger's and the
#                      engine's cap]  MIN_AMOUNT [1, smallest obligation in token units]  SETTLEMENT_TIMEOUT [3600,
#                      600..2592000 s: after a close, anyone may unwind an unsettled epoch]  ENGINE_FUNDING [0.5ether]
#                      VAULT_FUNDING [0.002ether]  CALLBACK_GAS [600000, at least 600000: the settlement callback's
#                      worst case is about 362k for the vault body]
#   The Wrackline release stack (watch and gate) is deployed with the Foundry scripts in docs/RUNBOOK.md, not here.
#   OUT_DIR [deployments]   where <stack>.env is written (addresses and tx hashes only)
#
# Fund the watch or engine generously: a reactive contract that owes REACT goes silent with no error (Run E). Then
# monitor it: `wrackline_monitor`, `GET /v1/monitor`, or the web app's board.

# local_rpc_url_ok <url>: succeeds only for http://127.0.0.1, http://localhost or http://[::1], with an optional
# :port (1-65535) and an optional trailing "/". No network access. Anything else, including userinfo
# (http://127.0.0.1:x@host), another scheme, a path, a query or trailing characters, fails.
local_rpc_url_ok() {
  local re='^http://(127\.0\.0\.1|localhost|\[::1\])(:([0-9]{1,5}))?/?$' port
  [[ "$1" =~ $re ]] || return 1
  port="${BASH_REMATCH[3]}"
  [ -z "$port" ] || { [ "$((10#$port))" -ge 1 ] && [ "$((10#$port))" -le 65535 ]; }
}

# local_anvil_node_ok <name> <url>: the node behind <url> is anvil (web3_clientVersion "anvil/...") on chain id 31337,
# or LOCAL_ANVIL_CHAIN_ID if set. Uses cast.
local_anvil_node_ok() {
  local name="$1" rpc="$2" want="${LOCAL_ANVIL_CHAIN_ID:-31337}" client id
  [[ "$want" =~ ^[0-9]+$ ]] || { echo "LOCAL_ANVIL_CHAIN_ID must be a decimal chain id (got $want)" >&2; return 1; }
  client="$(cast client --rpc-url "$rpc" 2>/dev/null)" || { echo "$name: no answer from $rpc" >&2; return 1; }
  case "$client" in anvil/*) ;; *) echo "$name: $rpc is not anvil (client version: ${client:-none}). LOCAL_ANVIL=1 is for a local anvil only" >&2; return 1 ;; esac
  id="$(cast chain-id --rpc-url "$rpc" 2>/dev/null)" || { echo "$name: could not read the chain id from $rpc" >&2; return 1; }
  [ "$id" = "$want" ] || { echo "$name: chain id ${id:-none}, but LOCAL_ANVIL=1 requires $want (start anvil with --chain-id $want, or set LOCAL_ANVIL_CHAIN_ID)" >&2; return 1; }
}

# local_anvil_guard: every RPC passes local_rpc_url_ok (all checked before any request), then local_anvil_node_ok.
local_anvil_guard() {
  local name
  for name in RPC_SEPOLIA RPC_BASE_SEPOLIA RPC_LASNA; do
    local_rpc_url_ok "${!name}" || { echo "LOCAL_ANVIL=1 needs $name to be exactly http://127.0.0.1[:port], http://localhost[:port] or http://[::1][:port] (got ${!name})" >&2; return 2; }
  done
  for name in RPC_SEPOLIA RPC_BASE_SEPOLIA RPC_LASNA; do
    local_anvil_node_ok "$name" "${!name}" || return 1
  done
}

# shellcheck source=lib/common.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/common.sh"

# wei_of <amount>: "0.5ether", "0.002ether", "100gwei" or "123" (wei) -> wei as a decimal string. Offline (cast).
wei_of() {
  local re='^([0-9]+(\.[0-9]+)?)(ether|gwei|wei)?$'
  [[ "$1" =~ $re ]] || { echo "not an amount: $1 (use e.g. 0.5ether)" >&2; return 2; }
  if [ -z "${BASH_REMATCH[3]}" ] || [ "${BASH_REMATCH[3]}" = wei ]; then
    wl_is_uint "${BASH_REMATCH[1]}" || { echo "a wei amount must be whole: $1" >&2; return 2; }
    printf '%s' "${BASH_REMATCH[1]}"
  else
    cast to-wei "${BASH_REMATCH[1]}" "${BASH_REMATCH[3]}"
  fi
}

# strip_cast <text>: drop cast's human annotations ("1000000 [1e6]" -> "1000000") and surrounding whitespace.
strip_cast() { printf '%s' "$1" | sed -e 's/ \[[^]]*\]//g' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//'; }

# in_range <value> <min> <max>: a whole decimal number within [min, max], compared as strings of any length (no 64-bit
# overflow), so the constructors' bounds (600 s, 2^128-1) can be checked before anything is signed. No network.
in_range() { wl_is_uint "${1:-}" && wl_uint_ge "$1" "$2" && wl_uint_ge "$3" "$1"; }

# Sourced (by test/scripts/test-deploy-guard.sh): define the functions above and stop.
if [ "${BASH_SOURCE[0]}" != "$0" ]; then return 0; fi

set -euo pipefail
umask 077
wl_require_bash

STACK="${1:-}"
case "$STACK" in breaker|detection|clearing) ;; *) awk 'NR > 1 && !/^#/ { exit } NR > 1' "$0"; exit 2 ;; esac

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
wl_resolve_rpcs || exit 2
OUT_DIR="${OUT_DIR:-$ROOT/deployments}"
OUT="$OUT_DIR/$STACK.env"
PARTIAL="$OUT.partial"
RESUMING=0
# Nothing is written or truncated before these checks (X-04).
if [ -e "$PARTIAL" ]; then
  [ "${RESUME:-0}" = 1 ] || { echo "$PARTIAL exists: an earlier run did not finish. RESUME=1 continues it (recorded components are read back and reused); or move it away to start over." >&2; exit 2; }
  RESUMING=1
elif [ "${RESUME:-0}" = 1 ]; then
  echo "RESUME=1 but there is no $PARTIAL to resume" >&2; exit 2
fi
[ ! -e "$OUT" ] || [ "${FORCE:-0}" = 1 ] || { echo "$OUT exists. FORCE=1 replaces it once the new run completes (it is kept until then)." >&2; exit 2; }

wl_need forge cast || exit 2
CAST_TIMEOUT="${CAST_TIMEOUT:-60}"; SEND_TIMEOUT="${SEND_TIMEOUT:-90}"; RECEIPT_TIMEOUT="${RECEIPT_TIMEOUT:-300}"; FORGE_TIMEOUT="${FORGE_TIMEOUT:-600}"
CAST_BIN="$(type -P cast)"; FORGE_BIN="$(type -P forge)"
cast() { wl_timeout "$CAST_TIMEOUT" "$CAST_BIN" "$@"; }
wl_show_rpcs

# The callback proxies Reactive publishes in "Origins & Destinations". Base Sepolia is the destination for every stack here.
PROXY_BASE_SEPOLIA=0x476F44b11F5C942c58f4c8E3d0300E5710743585
# The token every stack uses: TestUSD on Base Sepolia, deployed by script/drive.sh deploy-origins.
TEST_USD="$(grep -E '^BASE_TEST_USD=' "$ROOT/deployments/origins.env" 2>/dev/null | tail -1 | cut -d= -f2- || true)"

ANVIL_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80   # anvil default account 0, public
if [ "${LOCAL_ANVIL:-0}" = "1" ]; then
  auth=(--private-key "$ANVIL_KEY")
else
  [ -n "${ACCOUNT:-}" ] || { echo "set ACCOUNT (keystore) and PASSWORD_FILE, or LOCAL_ANVIL=1 for a local fork" >&2; exit 2; }
  auth=(--account "$ACCOUNT")
  if [ -n "${PASSWORD_FILE:-}" ]; then
    wl_check_secret_file PASSWORD_FILE "$PASSWORD_FILE" "$ROOT" || exit 2
    auth+=(--password-file "$PASSWORD_FILE")
  fi
fi
ME="$(cast wallet address "${auth[@]}")"

# The anvil key is public, so anything it deploys on a real network can be controlled by anyone. Refuse it unless every
# RPC is a loopback URL served by anvil on the local chain id (see the header). Nothing has been sent before this point.
if [ "${LOCAL_ANVIL:-0}" = "1" ]; then
  rc=0; local_anvil_guard || rc=$?
  [ "$rc" -eq 0 ] || exit "$rc"
else
  wl_expect_chain "$RPC_SEPOLIA" 11155111 "RPC_SEPOLIA" || exit 1
  wl_expect_chain "$RPC_BASE_SEPOLIA" 84532 "RPC_BASE_SEPOLIA" || exit 1
  wl_expect_chain "$RPC_LASNA" 5318007 "RPC_LASNA" || exit 1
fi

log() { printf '%s\n' "$*" >&2; }
lc() { wl_lc "$1"; }
same() { [ "$(lc "$1")" = "$(lc "$2")" ] || { echo "READBACK MISMATCH for $3: chain says $1, expected $2" >&2; exit 1; }; }

# rb <rpc> <address> <sig> [args...] -> the value, without cast's annotations. A failed read stops the script: no read
# can fail inside another command's arguments and slip past set -e (X-05).
rb() {
  local out tries="${READBACK_TRIES:-5}" i=1
  # Public RPCs are load-balanced: a node can lag the one that mined the deploy by a few blocks, so a read right after a
  # deploy may see no code yet. Retry a failed call (never a wrong value) a few times before giving up.
  until out="$(cast call --rpc-url "$1" "${@:2}" 2>/dev/null)"; do
    [ "$i" -ge "$tries" ] && { echo "READBACK FAILED: $3 on $2 (after $tries tries)" >&2; exit 1; }
    sleep "${READBACK_DELAY:-3}"; i=$((i + 1))
  done
  strip_cast "$out"
}
# expect <what> <expected> <rpc> <address> <sig> [args...]: read back and compare, case-insensitively.
expect() { local what="$1" want="$2" v; shift 2; v="$(rb "$@")"; same "$v" "$want" "$what"; }
# expect_funded <what> <rpc> <address> <min wei>: the native balance is at least <min wei>.
expect_funded() {
  local b; b="$(cast balance "$3" --rpc-url "$2")" || { echo "READBACK FAILED: balance of $3" >&2; exit 1; }
  b="$(strip_cast "$b")"
  wl_uint_ge "$b" "$4" || { echo "READBACK MISMATCH for $1: balance $b wei, expected at least $4" >&2; exit 1; }
}
# expect_reactive_funded <what> <address>: on Lasna, no debt and some REACT (balance or reserves) when funding was sent.
SYSTEM_LASNA=0x8888888888888888888888888888888888888888
expect_reactive_funded() {
  local debt bal res
  debt="$(rb "$RPC_LASNA" "$SYSTEM_LASNA" 'debt(address)(uint256)' "$2")"
  [ "$debt" = 0 ] || { echo "READBACK MISMATCH for $1: owes $debt wei of REACT; it will receive nothing" >&2; exit 1; }
  bal="$(strip_cast "$(cast balance "$2" --rpc-url "$RPC_LASNA")")"; res="$(rb "$RPC_LASNA" "$SYSTEM_LASNA" 'reserves(address)(uint256)' "$2")"
  if [ "$3" != 0 ] && [ "$bal" = 0 ] && [ "$res" = 0 ]; then echo "READBACK MISMATCH for $1: no REACT balance or reserves" >&2; exit 1; fi
  log "  $1: balance $bal wei, reserves $res wei, debt 0"
}

# The record: built in $PARTIAL, one atomic write per key, renamed to $OUT at the end (X-04).
put() {
  local v; v="$(printf '%s' "$2" | tr -d '\r\n')"
  { [ -f "$PARTIAL" ] && grep -v "^$1=" "$PARTIAL" || true; printf '%s=%s\n' "$1" "$v"; } > "$PARTIAL.tmp"
  mv "$PARTIAL.tmp" "$PARTIAL"
}
recorded() { [ -f "$PARTIAL" ] && grep -E "^$1=" "$PARTIAL" | tail -1 | cut -d= -f2- || true; }
# reuse <KEY>: on RESUME=1, print the address recorded for KEY and succeed; otherwise fail, so the caller deploys.
reuse() {
  [ "$RESUMING" = 1 ] || return 1
  local a; a="$(recorded "$1")"
  [ -n "$a" ] || return 1
  wl_is_addr "$a" || { echo "$PARTIAL: $1=$a is not an address" >&2; exit 1; }
  log "resume: reusing $1 $a (read back below)"
  printf '%s' "$a"
}
on_exit() {
  local rc=$?
  [ "$rc" -eq 0 ] && return 0
  if [ -f "$PARTIAL" ]; then
    log ""
    log "INCOMPLETE (exit $rc). Recorded so far in $PARTIAL; anything deployed here is funded and unused:"
    grep -E '^[A-Z_]+=0x[0-9a-fA-F]{40}$' "$PARTIAL" | grep -vE '^(DEPLOYER|PREDICTED_VAULT)=' | sed 's/^/  /' >&2 || true
    log "Fix the cause and re-run with RESUME=1 to reuse them instead of deploying and funding everything again."
  fi
}
trap on_exit EXIT

# deploy <rpc> <path:Name> [value] [constructor args...] -> prints the address. Builds once per call (cached).
# forge's stderr is shown. A timeout exits 3: the deployment may have been broadcast and is not recorded (X-08).
deploy() {
  local rpc="$1" target="$2" value="$3"; shift 3
  local args=(); [ $# -gt 0 ] && args=(--constructor-args "$@")
  local val=(); [ "$value" != "0" ] && val=(--value "$value")
  local out rc=0 a
  out="$(wl_timeout "$FORGE_TIMEOUT" "$FORGE_BIN" create --root "$ROOT" --rpc-url "$rpc" "${auth[@]}" --broadcast --json ${val[@]+"${val[@]}"} "$target" ${args[@]+"${args[@]}"})" || rc=$?
  if [ "$rc" -ne 0 ]; then
    if wl_timed_out "$rc"; then echo "forge create timed out after ${FORGE_TIMEOUT}s for $target. It may have been broadcast and is NOT recorded: check the deployer's latest transaction before resuming." >&2; exit 3; fi
    echo "forge create failed for $target" >&2; exit 1
  fi
  a="$(wl_json_field "$out" deployedTo)"
  wl_is_addr "$a" || { echo "forge create for $target returned no address" >&2; exit 1; }
  printf '%s' "$a"
}
# send <rpc> <to> <sig> [args...] -> the tx hash, only if the receipt status is 1. Sent with --async so the hash is
# known (and printed) before the wait; a receipt timeout exits 3 with it (X-08).
send() {
  local rpc="$1" out rc=0 h st; shift
  out="$(wl_timeout "$SEND_TIMEOUT" "$CAST_BIN" send --async --rpc-url "$rpc" "${auth[@]}" "$@")" || rc=$?
  if [ "$rc" -ne 0 ]; then
    if wl_timed_out "$rc"; then echo "cast send timed out after ${SEND_TIMEOUT}s ($2). It may have been broadcast: check the deployer's latest transaction before resuming." >&2; exit 3; fi
    echo "cast send failed ($2)" >&2; exit 1
  fi
  h="$(printf '%s' "$out" | tr -d '[:space:]')"
  wl_is_hash "$h" || { echo "cast send returned no transaction hash ($2)" >&2; exit 1; }
  log "sent $h ($2), waiting for the receipt"
  rc=0; st="$(wl_timeout "$RECEIPT_TIMEOUT" "$CAST_BIN" receipt "$h" status --rpc-url "$rpc")" || rc=$?
  [ "$rc" -eq 0 ] || { echo "TIMEOUT or read error: $h was broadcast but has no receipt yet. Check it before resuming." >&2; exit 3; }
  case "$st" in 1|0x1|true|"1 (success)") ;; *) echo "tx $h did not succeed (status $st)" >&2; exit 1 ;; esac
  printf '%s' "$h"
}
call() { rb "$@"; }

# Validate every parameter before anything is written or signed (X-11).
uint_param() { wl_is_uint "$2" || { echo "$1 must be a whole number (got '$2')" >&2; exit 2; }; }
addr_param() { wl_is_addr "$2" || { echo "$1 must be an address (got '$2')" >&2; exit 2; }; }
wei_param() { wei_of "$2" >/dev/null || { echo "$1: bad amount '$2'" >&2; exit 2; }; }

WATCH_FUNDING="${WATCH_FUNDING:-0.5ether}"; RECEIVER_FUNDING="${RECEIVER_FUNDING:-0.002ether}"
ENGINE_FUNDING="${ENGINE_FUNDING:-0.5ether}"; VAULT_FUNDING="${VAULT_FUNDING:-0.002ether}"
TOKEN="${TOKEN:-$TEST_USD}"; [ -n "$TOKEN" ] || { echo "TOKEN not set and no BASE_TEST_USD in deployments/origins.env: run script/drive.sh deploy-origins first" >&2; exit 2; }; addr_param TOKEN "$TOKEN"
# range_param <name> <value> <min> <max>: a whole number within [min, max] (see in_range).
range_param() {
  uint_param "$1" "$2"
  in_range "$2" "$3" "$4" || { echo "$1 must be between $3 and $4 (got '$2')" >&2; exit 2; }
}

if [ "$STACK" = "breaker" ] || [ "$STACK" = "detection" ]; then
  GUARDIAN="${GUARDIAN:-$ME}"; UNFREEZE_DELAY="${UNFREEZE_DELAY:-3600}"; SCOPE_LABEL="${SCOPE_LABEL:-$STACK.vault.base}"
  addr_param GUARDIAN "$GUARDIAN"
  # BreakerReceiver.MIN_UNFREEZE_DELAY / MAX_UNFREEZE_DELAY (audit C-14): the constructor reverts outside this range.
  range_param UNFREEZE_DELAY "$UNFREEZE_DELAY" 600 2592000
  wl_is_label "$SCOPE_LABEL" || { echo "SCOPE_LABEL must be 1-64 characters of A-Z a-z 0-9 . _ - (got '$SCOPE_LABEL')" >&2; exit 2; }
  wei_param WATCH_FUNDING "$WATCH_FUNDING"; wei_param RECEIVER_FUNDING "$RECEIVER_FUNDING"
  PARAMS="guardian=$GUARDIAN delay=$UNFREEZE_DELAY scope=$SCOPE_LABEL token=$TOKEN"
  if [ "$STACK" = "detection" ]; then
    METRIC_EVENT="${METRIC_EVENT:-Withdrawal(address,uint256)}"
    PER_EVENT_CAP="${PER_EVENT_CAP:-1000000}"; CUMULATIVE_CAP="${CUMULATIVE_CAP:-0}"; WINDOW_SECONDS="${WINDOW_SECONDS:-0}"
    ev_re='^[A-Za-z_][A-Za-z0-9_]*\([][A-Za-z0-9_,]*\)$'
    [[ "$METRIC_EVENT" =~ $ev_re ]] || { echo "METRIC_EVENT must be an event signature such as Withdrawal(address,uint256)" >&2; exit 2; }
    uint_param PER_EVENT_CAP "$PER_EVENT_CAP"; uint_param CUMULATIVE_CAP "$CUMULATIVE_CAP"; uint_param WINDOW_SECONDS "$WINDOW_SECONDS"
    # DetectionWatch.MAX_WINDOW_SECONDS (audit C-07): a cumulative cap needs a window of at most 365 days.
    if [ "$CUMULATIVE_CAP" != 0 ]; then range_param WINDOW_SECONDS "$WINDOW_SECONDS" 1 31536000; fi
    [ -z "${METRIC_EMITTER:-}" ] || addr_param METRIC_EMITTER "$METRIC_EMITTER"
    PARAMS="$PARAMS event=$METRIC_EVENT rule=$PER_EVENT_CAP,$CUMULATIVE_CAP,$WINDOW_SECONDS emitter=${METRIC_EMITTER:-deploy}"
  fi
else
  CLEARER="${CLEARER:-$ME}"; MAX_OBLIGATIONS="${MAX_OBLIGATIONS:-16}"; MAX_PARTICIPANTS="${MAX_PARTICIPANTS:-8}"; CALLBACK_GAS="${CALLBACK_GAS:-600000}"
  MIN_AMOUNT="${MIN_AMOUNT:-1}"; SETTLEMENT_TIMEOUT="${SETTLEMENT_TIMEOUT:-3600}"
  addr_param CLEARER "$CLEARER"
  # The ledger's constructor bounds (MAX_OBLIGATIONS_LIMIT 32, MAX_PARTICIPANTS_LIMIT 8, MIN_AMOUNT 1..2^128-1); one
  # MAX_PARTICIPANTS for the ledger and the engine (the engine allows up to 16, and must be at least the ledger's).
  range_param MAX_OBLIGATIONS "$MAX_OBLIGATIONS" 1 32
  range_param MAX_PARTICIPANTS "$MAX_PARTICIPANTS" 2 8
  range_param MIN_AMOUNT "$MIN_AMOUNT" 1 340282366920938463463374607431768211455
  # SettlementVault.MIN/MAX_SETTLEMENT_TIMEOUT.
  range_param SETTLEMENT_TIMEOUT "$SETTLEMENT_TIMEOUT" 600 2592000
  range_param CALLBACK_GAS "$CALLBACK_GAS" 600000 30000000
  wei_param ENGINE_FUNDING "$ENGINE_FUNDING"; wei_param VAULT_FUNDING "$VAULT_FUNDING"
  PARAMS="clearer=$CLEARER max_obligations=$MAX_OBLIGATIONS max_participants=$MAX_PARTICIPANTS min_amount=$MIN_AMOUNT settlement_timeout=$SETTLEMENT_TIMEOUT callback_gas=$CALLBACK_GAS token=$TOKEN"
fi

log "stack=$STACK deployer=$ME"
if [ "$RESUMING" = 1 ]; then
  [ "$(recorded STACK)" = "$STACK" ] || { echo "$PARTIAL is for stack '$(recorded STACK)', not $STACK" >&2; exit 2; }
  [ "$(lc "$(recorded DEPLOYER)")" = "$(lc "$ME")" ] || { echo "resume: $PARTIAL was deployed by $(recorded DEPLOYER), not $ME" >&2; exit 2; }
else
  mkdir -p "$OUT_DIR"
  put STACK "$STACK"; put DEPLOYER "$ME"
fi
# Every parameter that shapes a contract. A resume with different values is refused.
params_check() {
  local p="$1"
  if [ "$RESUMING" = 1 ]; then
    [ "$(recorded PARAMS)" = "$p" ] || { echo "resume refused: parameters changed since the partial run. Recorded: $(recorded PARAMS)  Now: $p" >&2; exit 2; }
  else
    put PARAMS "$p"
  fi
}

params_check "$PARAMS"
if [ "$RESUMING" = 1 ]; then
  while IFS='=' read -r k v; do
    case "$k" in CONTROLLER|WATCH|RECEIVER|VAULT|METRIC_EMITTER|LEDGER|ENGINE|PREDICTED_VAULT) wl_is_addr "$v" || { echo "$PARTIAL: $k=$v is not an address" >&2; exit 1; } ;; esac
  done < "$PARTIAL"
fi

if [ "$STACK" = "breaker" ] || [ "$STACK" = "detection" ]; then
  SCOPE="$(cast keccak "$SCOPE_LABEL")"

  if [ "$STACK" = "breaker" ]; then
    CONTROLLER="$(reuse CONTROLLER)" || CONTROLLER="$(deploy "$RPC_SEPOLIA" src/breaker/GuardianController.sol:GuardianController 0 "$ME")"
    put CONTROLLER "$CONTROLLER"
    expect "controller owner" "$ME" "$RPC_SEPOLIA" "$CONTROLLER" 'owner()(address)'
    expect "controller pending owner (two-step handover, none pending)" 0x0000000000000000000000000000000000000000 "$RPC_SEPOLIA" "$CONTROLLER" 'pendingOwner()(address)'
    log "GuardianController (Sepolia)  $CONTROLLER"
    WATCH="$(reuse WATCH)" || WATCH="$(deploy "$RPC_LASNA" src/breaker/BreakerWatch.sol:BreakerWatch "${WATCH_FUNDING:-0.5ether}" 11155111 "$CONTROLLER" 400000)"
    put WATCH "$WATCH"
    expect "watch controller" "$CONTROLLER" "$RPC_LASNA" "$WATCH" 'CONTROLLER()(address)'
  else
    if [ -n "${METRIC_EMITTER:-}" ]; then
      METRIC="$METRIC_EMITTER"
      log "METRIC_EMITTER given: $METRIC is not read back for an owner. Whoever can emit its event can trip the scope (audit C-09)."
    else
      METRIC="$(reuse METRIC_EMITTER)" || { METRIC="$(deploy "$RPC_SEPOLIA" src/harness/MetricEmitter.sol:MetricEmitter 0)"; log "MetricEmitter (Sepolia, DEMO)  $METRIC"; }
      # Owner-only since audit C-09: only this deployer can emit, so only it can drive the demo.
      expect "metric emitter owner (the only account that can emit)" "$ME" "$RPC_SEPOLIA" "$METRIC" 'OWNER()(address)'
    fi
    put METRIC_EMITTER "$METRIC"
    TOPIC="$(cast keccak "${METRIC_EVENT:-Withdrawal(address,uint256)}")"
    RULE="(${PER_EVENT_CAP:-1000000},${CUMULATIVE_CAP:-0},${WINDOW_SECONDS:-0})"
    WATCH="$(reuse WATCH)" || WATCH="$(deploy "$RPC_LASNA" src/breaker/DetectionWatch.sol:DetectionWatch "${WATCH_FUNDING:-0.5ether}" 11155111 "$METRIC" "$TOPIC" "$SCOPE" "$RULE" 400000)"
    put WATCH "$WATCH"
    expect "detector metric emitter" "$METRIC" "$RPC_LASNA" "$WATCH" 'METRIC_EMITTER()(address)'
    expect "detector scope" "$SCOPE" "$RPC_LASNA" "$WATCH" 'SCOPE()(bytes32)'
    expect "detector topic" "$TOPIC" "$RPC_LASNA" "$WATCH" 'METRIC_TOPIC0()(bytes32)'
    rule_now="$(rb "$RPC_LASNA" "$WATCH" 'rule()(uint256,uint256,uint64)' | tr '\n' ',' | sed 's/,$//')"
    same "$rule_now" "${PER_EVENT_CAP:-1000000},${CUMULATIVE_CAP:-0},${WINDOW_SECONDS:-0}" "detector rule (perEventCap,cumulativeCap,windowSeconds)"
    put METRIC_TOPIC "$TOPIC"
  fi
  expect "watch origin chain id" 11155111 "$RPC_LASNA" "$WATCH" 'ORIGIN_CHAIN_ID()(uint256)'
  expect "watch callback gas limit" 400000 "$RPC_LASNA" "$WATCH" 'CALLBACK_GAS_LIMIT()(uint64)'
  expect "watch owner" "$ME" "$RPC_LASNA" "$WATCH" 'OWNER()(address)'
  expect "watch active (not paused)" true "$RPC_LASNA" "$WATCH" 'active()(bool)'
  expect_reactive_funded "watch funding" "$WATCH" "$(wei_of "${WATCH_FUNDING:-0.5ether}")"
  log "$( [ "$STACK" = breaker ] && echo BreakerWatch || echo DetectionWatch ) (Lasna)  $WATCH"

  RECEIVER="$(reuse RECEIVER)" || RECEIVER="$(deploy "$RPC_BASE_SEPOLIA" src/breaker/BreakerReceiver.sol:BreakerReceiver "${RECEIVER_FUNDING:-0.002ether}" "$PROXY_BASE_SEPOLIA" "$WATCH" "$GUARDIAN" "$UNFREEZE_DELAY")"
  put RECEIVER "$RECEIVER"
  expect "receiver callback sender" "$WATCH" "$RPC_BASE_SEPOLIA" "$RECEIVER" '_CALLBACK_SENDER()(address)'
  expect "receiver callback proxy" "$PROXY_BASE_SEPOLIA" "$RPC_BASE_SEPOLIA" "$RECEIVER" '_SERVICE_PROVIDER()(address)'
  expect "receiver guardian" "$GUARDIAN" "$RPC_BASE_SEPOLIA" "$RECEIVER" 'guardian()(address)'
  expect "receiver unfreeze delay" "$UNFREEZE_DELAY" "$RPC_BASE_SEPOLIA" "$RECEIVER" 'UNFREEZE_DELAY()(uint64)'
  expect "receiver pending guardian (two-step handover, none pending)" 0x0000000000000000000000000000000000000000 "$RPC_BASE_SEPOLIA" "$RECEIVER" 'pendingGuardian()(address)'
  expect_funded "receiver funding" "$RPC_BASE_SEPOLIA" "$RECEIVER" "$(wei_of "${RECEIVER_FUNDING:-0.002ether}")"
  log "BreakerReceiver (Base Sepolia) $RECEIVER"

  if [ "$(rb "$RPC_LASNA" "$WATCH" 'destinationsSet()(bool)')" = "true" ]; then
    log "destinations already set (resumed run); reading them back"
  else
    tx="$(send "$RPC_LASNA" "$WATCH" 'setDestinations((uint256,address)[])' "[(84532,$RECEIVER)]")"
    log "setDestinations tx $tx"; put DESTINATIONS_TX "$tx"
  fi
  expect "watch destinations set" true "$RPC_LASNA" "$WATCH" 'destinationsSet()(bool)'
  expect "watch destination count" 1 "$RPC_LASNA" "$WATCH" 'destinationCount()(uint256)'
  expect "watch destination 0" "(84532, $RECEIVER)" "$RPC_LASNA" "$WATCH" 'destinationAt(uint256)((uint256,address))' 0

  VAULT="$(reuse VAULT)" || VAULT="$(deploy "$RPC_BASE_SEPOLIA" src/breaker/FreezableVault.sol:FreezableVault 0 "$RECEIVER" "$SCOPE" "$TOKEN")"
  put VAULT "$VAULT"
  expect "vault breaker" "$RECEIVER" "$RPC_BASE_SEPOLIA" "$VAULT" 'BREAKER()(address)'
  expect "vault scope" "$SCOPE" "$RPC_BASE_SEPOLIA" "$VAULT" 'BREAKER_SCOPE()(bytes32)'
  expect "vault token" "$TOKEN" "$RPC_BASE_SEPOLIA" "$VAULT" 'TOKEN()(address)'
  log "FreezableVault (Base Sepolia)  $VAULT"; put SCOPE "$SCOPE"; put SCOPE_LABEL "$SCOPE_LABEL"
fi

if [ "$STACK" = "clearing" ]; then
  LEDGER="$(reuse LEDGER)" || LEDGER="$(deploy "$RPC_BASE_SEPOLIA" src/clearing/ObligationLedger.sol:ObligationLedger 0 "$TOKEN" "$CLEARER" "$MAX_OBLIGATIONS" "$MAX_PARTICIPANTS" "$MIN_AMOUNT")"
  put LEDGER "$LEDGER"
  expect "ledger clearer" "$CLEARER" "$RPC_BASE_SEPOLIA" "$LEDGER" 'CLEARER()(address)'
  expect "ledger token" "$TOKEN" "$RPC_BASE_SEPOLIA" "$LEDGER" 'TOKEN()(address)'
  expect "ledger deployer (the only account that may bindVault)" "$ME" "$RPC_BASE_SEPOLIA" "$LEDGER" 'DEPLOYER()(address)'
  expect "ledger max obligations per epoch" "$MAX_OBLIGATIONS" "$RPC_BASE_SEPOLIA" "$LEDGER" 'MAX_OBLIGATIONS_PER_EPOCH()(uint256)'
  expect "ledger max participants" "$MAX_PARTICIPANTS" "$RPC_BASE_SEPOLIA" "$LEDGER" 'MAX_PARTICIPANTS()(uint256)'
  expect "ledger min amount" "$MIN_AMOUNT" "$RPC_BASE_SEPOLIA" "$LEDGER" 'MIN_AMOUNT()(uint256)'
  log "ObligationLedger (Base Sepolia) $LEDGER"

  # The engine's vault is immutable and the vault's engine is immutable. Break the cycle by predicting the vault's
  # address: it is the deployer's NEXT contract on Base Sepolia. Any Base transaction from this account between here and
  # the vault deploy breaks the prediction, and the readback below catches it.
  next_base_address() { cast compute-address "$ME" --nonce "$(strip_cast "$(cast nonce "$ME" --rpc-url "$RPC_BASE_SEPOLIA")")" | grep -oE '0x[0-9a-fA-F]{40}'; }
  if ENGINE="$(reuse ENGINE)"; then
    PREDICTED="$(rb "$RPC_LASNA" "$ENGINE" 'VAULT()(address)')"
  else
    PREDICTED="$(next_base_address)"
    ENGINE="$(deploy "$RPC_LASNA" src/clearing/ClearingEngine.sol:ClearingEngine "${ENGINE_FUNDING:-0.5ether}" 84532 "$LEDGER" 84532 "$PREDICTED" "$CALLBACK_GAS" "$MAX_PARTICIPANTS")"
  fi
  put ENGINE "$ENGINE"; put PREDICTED_VAULT "$PREDICTED"
  log "ClearingEngine (Lasna)         $ENGINE"
  expect "engine ledger" "$LEDGER" "$RPC_LASNA" "$ENGINE" 'LEDGER()(address)'
  expect "engine origin chain id" 84532 "$RPC_LASNA" "$ENGINE" 'ORIGIN_CHAIN_ID()(uint256)'
  expect "engine destination chain id" 84532 "$RPC_LASNA" "$ENGINE" 'DESTINATION_CHAIN_ID()(uint256)'
  expect "engine callback gas limit" "$CALLBACK_GAS" "$RPC_LASNA" "$ENGINE" 'CALLBACK_GAS_LIMIT()(uint64)'
  # The same cap as the ledger's, so an epoch the ledger accepts never exceeds what the engine clears.
  expect "engine max participants (equal to the ledger's)" "$MAX_PARTICIPANTS" "$RPC_LASNA" "$ENGINE" 'MAX_PARTICIPANTS()(uint256)'
  expect_reactive_funded "engine funding" "$ENGINE" "$(wei_of "${ENGINE_FUNDING:-0.5ether}")"
  if ! VAULT="$(reuse VAULT)"; then
    same "$(next_base_address)" "$PREDICTED" "vault address prediction: the engine expects its vault at $PREDICTED, and the deployer's next Base Sepolia address must be that. If a Base transaction slipped in, the engine cannot be completed; start over without RESUME"
    VAULT="$(deploy "$RPC_BASE_SEPOLIA" src/clearing/SettlementVault.sol:SettlementVault "${VAULT_FUNDING:-0.002ether}" "$PROXY_BASE_SEPOLIA" "$ENGINE" "$TOKEN" "$LEDGER" "$SETTLEMENT_TIMEOUT")"
  fi
  put VAULT "$VAULT"
  same "$VAULT" "$PREDICTED" "vault address prediction (a Base transaction slipped in between?)"
  expect "engine vault" "$VAULT" "$RPC_LASNA" "$ENGINE" 'VAULT()(address)'
  expect "vault engine" "$ENGINE" "$RPC_BASE_SEPOLIA" "$VAULT" '_CALLBACK_SENDER()(address)'
  expect "vault callback proxy" "$PROXY_BASE_SEPOLIA" "$RPC_BASE_SEPOLIA" "$VAULT" '_SERVICE_PROVIDER()(address)'
  expect "vault token" "$TOKEN" "$RPC_BASE_SEPOLIA" "$VAULT" 'TOKEN()(address)'
  expect "vault ledger" "$LEDGER" "$RPC_BASE_SEPOLIA" "$VAULT" 'LEDGER()(address)'
  expect "vault settlement timeout" "$SETTLEMENT_TIMEOUT" "$RPC_BASE_SEPOLIA" "$VAULT" 'SETTLEMENT_TIMEOUT()(uint64)'
  same "$(rb "$RPC_BASE_SEPOLIA" "$VAULT" 'TOKEN()(address)')" "$(rb "$RPC_BASE_SEPOLIA" "$LEDGER" 'TOKEN()(address)')" "vault.TOKEN() == ledger.TOKEN()"
  expect_funded "vault funding" "$RPC_BASE_SEPOLIA" "$VAULT" "$(wei_of "${VAULT_FUNDING:-0.002ether}")"
  log "SettlementVault (Base Sepolia) $VAULT"; put TOKEN "$TOKEN"

  # One-shot binding, deployer only. It is a Base Sepolia transaction from this account, so it must come AFTER the vault
  # deploy (it would otherwise use the nonce the vault address was predicted from). Until it lands, register reverts.
  bound="$(rb "$RPC_BASE_SEPOLIA" "$LEDGER" 'vault()(address)')"
  if [ "$(lc "$bound")" = 0x0000000000000000000000000000000000000000 ]; then
    tx="$(send "$RPC_BASE_SEPOLIA" "$LEDGER" 'bindVault(address)' "$VAULT")"
    log "bindVault tx $tx"; put BIND_VAULT_TX "$tx"
  elif [ "$(lc "$bound")" = "$(lc "$VAULT")" ]; then
    log "ledger already bound to the vault (resumed run); reading it back"
  else
    echo "READBACK MISMATCH for ledger vault: the ledger is bound to $bound, not $VAULT. bindVault is one-shot: start over without RESUME" >&2; exit 1
  fi
  expect "ledger vault (bindVault)" "$VAULT" "$RPC_BASE_SEPOLIA" "$LEDGER" 'vault()(address)'
  log "ledger bound to the vault. Participants must deposit into the vault BEFORE registering obligations."
fi

# Every read-back passed: publish the record in one rename (X-04).
put COMPLETE "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
mv "$PARTIAL" "$OUT"
log ""
log "Wrote $OUT (addresses only). Every binding above was read back from the chain."
cat "$OUT"
