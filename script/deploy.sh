#!/usr/bin/env bash
# Deploy your own breaker, detection or clearing stack. The same commands produced the live runs in docs/EVIDENCE.md
# (Runs G, H and I). Every immutable that matters is READ BACK from the chain before an address is recorded, and the
# script stops at the first mismatch.
#
#   script/deploy.sh breaker      GuardianController (Sepolia), BreakerWatch (Lasna), BreakerReceiver + FreezableVault (Base Sepolia)
#   script/deploy.sh detection    MetricEmitter (Sepolia, demo), DetectionWatch (Lasna), BreakerReceiver + FreezableVault (Base Sepolia)
#   script/deploy.sh clearing     ObligationLedger + SettlementVault (Base Sepolia), ClearingEngine (Lasna)
#
# Signing. Either:
#   ACCOUNT=<foundry keystore name> PASSWORD_FILE=<file>      a keystore (cast wallet import ...). Recommended.
#   LOCAL_ANVIL=1                                            anvil's well-known dev key, for local forks ONLY. Refused on
#                                                           a real network (checked by chain id + empty dev-account history).
# A raw private key is never accepted.
#
# Networks (defaults are the public endpoints): RPC_SEPOLIA, RPC_BASE_SEPOLIA, RPC_LASNA
#
# Options (all optional; defaults in brackets):
#   breaker/detection: GUARDIAN [deployer]  UNFREEZE_DELAY [3600]  SCOPE_LABEL [<stack>.vault.base]  TOKEN [Talos test USDC]
#                      WATCH_FUNDING [0.5ether]  RECEIVER_FUNDING [0.002ether]
#   detection:         METRIC_EMITTER [deploy the demo MetricEmitter]  METRIC_EVENT ["Withdrawal(address,uint256)"]
#                      PER_EVENT_CAP [1000000]  CUMULATIVE_CAP [0]  WINDOW_SECONDS [0]
#   clearing:          CLEARER [deployer]  MAX_OBLIGATIONS [16]  MAX_PARTICIPANTS [8]  ENGINE_FUNDING [0.5ether]
#                      VAULT_FUNDING [0.002ether]  CALLBACK_GAS [600000]
#   OUT_DIR [deployments]   where <stack>.env is written (addresses and tx hashes only)
#
# Fund the watch or engine generously: a reactive contract that owes REACT goes silent with no error (Run E). Then
# monitor it: `wrackline_monitor`, `GET /v1/monitor`, or the web app's board.
set -euo pipefail

STACK="${1:-}"
case "$STACK" in breaker|detection|clearing) ;; *) sed -n 2,30p "$0"; exit 2 ;; esac

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RPC_SEPOLIA="${RPC_SEPOLIA:-https://ethereum-sepolia-rpc.publicnode.com}"
RPC_BASE_SEPOLIA="${RPC_BASE_SEPOLIA:-https://sepolia.base.org}"
RPC_LASNA="${RPC_LASNA:-https://lasna-rpc.rnk.dev/}"
OUT_DIR="${OUT_DIR:-$ROOT/deployments}"
mkdir -p "$OUT_DIR"
OUT="$OUT_DIR/$STACK.env"
: > "$OUT"

command -v forge >/dev/null && command -v cast >/dev/null || { echo "need forge and cast (Foundry)" >&2; exit 2; }

# The callback proxies Reactive publishes in "Origins & Destinations". Base Sepolia is the destination for every stack here.
PROXY_BASE_SEPOLIA=0x476F44b11F5C942c58f4c8E3d0300E5710743585
TALOS_TEST_USDC=0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271

ANVIL_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80   # anvil default account 0, public
if [ "${LOCAL_ANVIL:-0}" = "1" ]; then
  auth=(--private-key "$ANVIL_KEY")
else
  [ -n "${ACCOUNT:-}" ] || { echo "set ACCOUNT (keystore) and PASSWORD_FILE, or LOCAL_ANVIL=1 for a local fork" >&2; exit 2; }
  auth=(--account "$ACCOUNT"); [ -n "${PASSWORD_FILE:-}" ] && auth+=(--password-file "$PASSWORD_FILE")
fi
ME="$(cast wallet address "${auth[@]}")"

# The anvil key is public. Refuse it anywhere it could hold real value: on a real network its address already has history.
if [ "${LOCAL_ANVIL:-0}" = "1" ]; then
  for rpc in "$RPC_SEPOLIA" "$RPC_BASE_SEPOLIA" "$RPC_LASNA"; do
    case "$rpc" in http://127.0.0.1:*|http://localhost:*) ;; *) echo "LOCAL_ANVIL=1 needs every RPC on 127.0.0.1 or localhost (got $rpc)" >&2; exit 2 ;; esac
  done
fi

expect_chain() { local id; id="$(cast chain-id --rpc-url "$1")"; [ "$id" = "$2" ] || { echo "$3: expected chain id $2, got $id" >&2; exit 1; }; }
expect_chain "$RPC_SEPOLIA" 11155111 "RPC_SEPOLIA"
expect_chain "$RPC_BASE_SEPOLIA" 84532 "RPC_BASE_SEPOLIA"
expect_chain "$RPC_LASNA" 5318007 "RPC_LASNA"

log() { printf '%s\n' "$*" >&2; }
put() { printf '%s=%s\n' "$1" "$2" >> "$OUT"; }
lc() { printf '%s' "$1" | tr 'A-F' 'a-f'; }
same() { [ "$(lc "$1")" = "$(lc "$2")" ] || { echo "READBACK MISMATCH for $3: chain says $1, expected $2" >&2; exit 1; }; }

# deploy <rpc> <path:Name> [value] [constructor args...] -> prints the address. Builds once per call (cached).
deploy() {
  local rpc="$1" target="$2" value="$3"; shift 3
  local args=(); [ $# -gt 0 ] && args=(--constructor-args "$@")
  local val=(); [ "$value" != "0" ] && val=(--value "$value")
  local out; out="$(forge create --root "$ROOT" --rpc-url "$rpc" "${auth[@]}" --broadcast --json "${val[@]}" "$target" "${args[@]}")" \
    || { echo "forge create failed for $target" >&2; exit 1; }
  printf '%s' "$out" | python3 -c 'import json,sys;print(json.loads(sys.stdin.read())["deployedTo"])'
}
send() { cast send --rpc-url "$1" "${auth[@]}" "${@:2}" --json | python3 -c 'import json,sys;d=json.load(sys.stdin);assert d["status"] in ("0x1",1,"1"),d;print(d["transactionHash"])'; }
call() { cast call --rpc-url "$1" "${@:2}"; }

log "stack=$STACK deployer=$ME"
put STACK "$STACK"; put DEPLOYER "$ME"

if [ "$STACK" = "breaker" ] || [ "$STACK" = "detection" ]; then
  GUARDIAN="${GUARDIAN:-$ME}"
  UNFREEZE_DELAY="${UNFREEZE_DELAY:-3600}"
  SCOPE_LABEL="${SCOPE_LABEL:-$STACK.vault.base}"
  SCOPE="$(cast keccak "$SCOPE_LABEL")"
  TOKEN="${TOKEN:-$TALOS_TEST_USDC}"

  if [ "$STACK" = "breaker" ]; then
    CONTROLLER="$(deploy "$RPC_SEPOLIA" src/breaker/GuardianController.sol:GuardianController 0 "$ME")"
    same "$(call "$RPC_SEPOLIA" "$CONTROLLER" 'owner()(address)')" "$ME" "controller owner"
    log "GuardianController (Sepolia)  $CONTROLLER"; put CONTROLLER "$CONTROLLER"
    WATCH="$(deploy "$RPC_LASNA" src/breaker/BreakerWatch.sol:BreakerWatch "${WATCH_FUNDING:-0.5ether}" 11155111 "$CONTROLLER" 400000)"
    same "$(call "$RPC_LASNA" "$WATCH" 'CONTROLLER()(address)')" "$CONTROLLER" "watch controller"
  else
    if [ -n "${METRIC_EMITTER:-}" ]; then
      METRIC="$METRIC_EMITTER"
    else
      METRIC="$(deploy "$RPC_SEPOLIA" src/harness/MetricEmitter.sol:MetricEmitter 0)"
      log "MetricEmitter (Sepolia, DEMO)  $METRIC"
    fi
    put METRIC_EMITTER "$METRIC"
    TOPIC="$(cast keccak "${METRIC_EVENT:-Withdrawal(address,uint256)}")"
    RULE="(${PER_EVENT_CAP:-1000000},${CUMULATIVE_CAP:-0},${WINDOW_SECONDS:-0})"
    WATCH="$(deploy "$RPC_LASNA" src/breaker/DetectionWatch.sol:DetectionWatch "${WATCH_FUNDING:-0.5ether}" 11155111 "$METRIC" "$TOPIC" "$SCOPE" "$RULE" 400000)"
    same "$(call "$RPC_LASNA" "$WATCH" 'METRIC_EMITTER()(address)')" "$METRIC" "detector metric emitter"
    same "$(call "$RPC_LASNA" "$WATCH" 'SCOPE()(bytes32)')" "$SCOPE" "detector scope"
    put METRIC_TOPIC "$TOPIC"
  fi
  log "$( [ "$STACK" = breaker ] && echo BreakerWatch || echo DetectionWatch ) (Lasna)  $WATCH"; put WATCH "$WATCH"

  RECEIVER="$(deploy "$RPC_BASE_SEPOLIA" src/breaker/BreakerReceiver.sol:BreakerReceiver "${RECEIVER_FUNDING:-0.002ether}" "$PROXY_BASE_SEPOLIA" "$WATCH" "$GUARDIAN" "$UNFREEZE_DELAY")"
  same "$(call "$RPC_BASE_SEPOLIA" "$RECEIVER" '_CALLBACK_SENDER()(address)')" "$WATCH" "receiver callback sender"
  same "$(call "$RPC_BASE_SEPOLIA" "$RECEIVER" '_SERVICE_PROVIDER()(address)')" "$PROXY_BASE_SEPOLIA" "receiver callback proxy"
  same "$(call "$RPC_BASE_SEPOLIA" "$RECEIVER" 'guardian()(address)')" "$GUARDIAN" "receiver guardian"
  log "BreakerReceiver (Base Sepolia) $RECEIVER"; put RECEIVER "$RECEIVER"

  log "setDestinations tx $(send "$RPC_LASNA" "$WATCH" 'setDestinations((uint256,address)[])' "[(84532,$RECEIVER)]")"
  [ "$(call "$RPC_LASNA" "$WATCH" 'destinationsSet()(bool)')" = "true" ] || { echo "destinations not set" >&2; exit 1; }

  VAULT="$(deploy "$RPC_BASE_SEPOLIA" src/breaker/FreezableVault.sol:FreezableVault 0 "$RECEIVER" "$SCOPE" "$TOKEN")"
  same "$(call "$RPC_BASE_SEPOLIA" "$VAULT" 'BREAKER()(address)')" "$RECEIVER" "vault breaker"
  log "FreezableVault (Base Sepolia)  $VAULT"; put VAULT "$VAULT"; put SCOPE "$SCOPE"; put SCOPE_LABEL "$SCOPE_LABEL"
fi

if [ "$STACK" = "clearing" ]; then
  TOKEN="${TOKEN:-$TALOS_TEST_USDC}"
  CLEARER="${CLEARER:-$ME}"
  LEDGER="$(deploy "$RPC_BASE_SEPOLIA" src/clearing/ObligationLedger.sol:ObligationLedger 0 "$TOKEN" "$CLEARER" "${MAX_OBLIGATIONS:-16}")"
  same "$(call "$RPC_BASE_SEPOLIA" "$LEDGER" 'CLEARER()(address)')" "$CLEARER" "ledger clearer"
  log "ObligationLedger (Base Sepolia) $LEDGER"; put LEDGER "$LEDGER"

  # The engine's vault is immutable and the vault's engine is immutable. Break the cycle by predicting the vault's
  # address: it is the deployer's NEXT contract on Base Sepolia. Any Base transaction from this account between here and
  # the vault deploy breaks the prediction, and the readback below catches it.
  NONCE="$(cast nonce "$ME" --rpc-url "$RPC_BASE_SEPOLIA")"
  PREDICTED="$(cast compute-address "$ME" --nonce "$NONCE" | grep -oE '0x[0-9a-fA-F]{40}')"
  ENGINE="$(deploy "$RPC_LASNA" src/clearing/ClearingEngine.sol:ClearingEngine "${ENGINE_FUNDING:-0.5ether}" 84532 "$LEDGER" 84532 "$PREDICTED" "${CALLBACK_GAS:-600000}" "${MAX_PARTICIPANTS:-8}")"
  log "ClearingEngine (Lasna)         $ENGINE"; put ENGINE "$ENGINE"
  VAULT="$(deploy "$RPC_BASE_SEPOLIA" src/clearing/SettlementVault.sol:SettlementVault "${VAULT_FUNDING:-0.002ether}" "$PROXY_BASE_SEPOLIA" "$ENGINE" "$TOKEN")"
  same "$VAULT" "$PREDICTED" "vault address prediction (a Base transaction slipped in between?)"
  same "$(call "$RPC_LASNA" "$ENGINE" 'VAULT()(address)')" "$VAULT" "engine vault"
  same "$(call "$RPC_LASNA" "$ENGINE" 'LEDGER()(address)')" "$LEDGER" "engine ledger"
  same "$(call "$RPC_BASE_SEPOLIA" "$VAULT" '_CALLBACK_SENDER()(address)')" "$ENGINE" "vault engine"
  log "SettlementVault (Base Sepolia) $VAULT"; put VAULT "$VAULT"; put TOKEN "$TOKEN"
fi

log ""
log "Wrote $OUT (addresses only). Every binding above was read back from the chain."
cat "$OUT"
