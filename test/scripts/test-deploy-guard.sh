#!/usr/bin/env bash
# Tests for the LOCAL_ANVIL=1 guard in script/deploy.sh (audit finding X-01). Run: test/scripts/test-deploy-guard.sh
#
#   1. local_rpc_url_ok against crafted URLs. Pure string checks, no network.
#   2. local_anvil_guard with `cast` replaced by a stub: client version, chain id, override, and that a bad URL stops
#      the guard before any request is made. No network.
#   3. deploy.sh itself with LOCAL_ANVIL=1 and a userinfo URL: refused before anything is sent. Needs forge and cast on
#      PATH (for the script's own tool check and `cast wallet address`), still no network. Skipped without them.
#   4. A real local anvil (127.0.0.1 only): passes on chain id 31337, refused on --chain-id 84532. Skipped without anvil.
#   5. in_range, the bound check behind the post-audit constructor limits (UNFREEZE_DELAY, SETTLEMENT_TIMEOUT 600..30 days,
#      MAX_PARTICIPANTS 2..8, MAX_OBLIGATIONS 1..32, MIN_AMOUNT 1..2^128-1). No network.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
# shellcheck source=../../script/deploy.sh
source "$ROOT/script/deploy.sh"

pass=0; fail=0
ok()  { pass=$((pass + 1)); }
bad() { fail=$((fail + 1)); printf 'FAIL: %s\n' "$*" >&2; }

accept() { if local_rpc_url_ok "$1"; then ok; else bad "should accept: $(printf '%q' "$1")"; fi; }
reject() { if local_rpc_url_ok "$1"; then bad "should reject: $(printf '%q' "$1")"; else ok; fi; }

# --- 1. URL check --------------------------------------------------------------------------------------------------
accept "http://127.0.0.1:8545"
accept "http://localhost:8545"
accept "http://[::1]:8545"
accept "http://127.0.0.1"
accept "http://localhost/"
accept "http://127.0.0.1:8545/"
accept "http://127.0.0.1:1"
accept "http://127.0.0.1:65535"

# Userinfo: the audit's repro sent this to sepolia.base.org.
reject "http://127.0.0.1:x@sepolia.base.org"
reject "http://127.0.0.1:8545@sepolia.base.org"
reject "http://localhost:8545@sepolia.base.org:443"
reject "http://user:pw@127.0.0.1:8545"
reject "http://@127.0.0.1:8545"
# Other hosts that start or end like loopback.
reject "http://127.0.0.1.nip.io:8545"
reject "http://127.0.0.1:8545.evil.example"
reject "http://localhost.evil.example:8545"
reject "http://localhostx:8545"
reject "http://127.0.0.2:8545"
reject "http://127.1:8545"
reject "http://0.0.0.0:8545"
reject "http://[0:0:0:0:0:0:0:1]:8545"
reject "http://[::1]x:8545"
reject "http://sepolia.base.org"
# Scheme and case.
reject "https://127.0.0.1:8545"
reject "ws://localhost:8545"
reject "HTTP://127.0.0.1:8545"
reject "http://LOCALHOST:8545"
reject "http:/127.0.0.1:8545"
reject "127.0.0.1:8545"
# Ports.
reject "http://127.0.0.1:"
reject "http://127.0.0.1:0"
reject "http://127.0.0.1:65536"
reject "http://127.0.0.1:123456"
reject "http://127.0.0.1:-1"
# Anything after the authority.
reject "http://127.0.0.1:8545/rpc"
reject "http://127.0.0.1:8545//"
reject "http://127.0.0.1:8545?x=1"
reject "http://127.0.0.1:8545#x"
reject "http://127.0.0.1:8545\\@evil.example"
# Whitespace and control characters.
reject ""
reject " http://127.0.0.1:8545"
reject "http://127.0.0.1:8545 "
reject $'http://127.0.0.1:8545\nhttps://sepolia.base.org'
reject $'http://127.0.0.1:8545\r'
reject $'http://127.0.0.1:8545\t'

# --- 2. Guard with a stubbed cast -----------------------------------------------------------------------------------
CALLS="$(mktemp)"; trap 'rm -f "$CALLS"' EXIT
STUB_CLIENT="anvil/v1.10.1"; STUB_CHAIN_ID=31337; STUB_FAIL=0
cast() {
  printf '%s\n' "$*" >> "$CALLS"
  [ "$STUB_FAIL" = 1 ] && return 1
  case "$1" in
    client) printf '%s\n' "$STUB_CLIENT" ;;
    chain-id) printf '%s\n' "$STUB_CHAIN_ID" ;;
    *) echo "unexpected cast $*" >&2; return 1 ;;
  esac
}

# guard_case <expected exit code> <description>: runs local_anvil_guard in a subshell, stderr captured in $ERR.
guard_case() {
  local want="$1" what="$2" got
  : > "$CALLS"
  ERR="$( { local_anvil_guard; } 2>&1 >/dev/null )"; got=$?
  if [ "$got" = "$want" ]; then ok; else bad "$what: exit $got, expected $want ($ERR)"; fi
}
reset_env() {
  RPC_SEPOLIA="http://127.0.0.1:8545"; RPC_BASE_SEPOLIA="http://localhost:8546"; RPC_LASNA="http://[::1]:8547/"
  STUB_CLIENT="anvil/v1.10.1"; STUB_CHAIN_ID=31337; STUB_FAIL=0; unset LOCAL_ANVIL_CHAIN_ID
}

reset_env
guard_case 0 "three loopback anvils on 31337"
[ "$(grep -c '^client' "$CALLS")" = 3 ] && [ "$(grep -c '^chain-id' "$CALLS")" = 3 ] && ok || bad "every RPC is asked for client version and chain id"

reset_env; RPC_LASNA="http://127.0.0.1:x@sepolia.base.org"
guard_case 2 "userinfo URL"
[ ! -s "$CALLS" ] && ok || bad "a bad URL must stop the guard before any request (calls: $(tr '\n' ';' < "$CALLS"))"
case "$ERR" in *RPC_LASNA*sepolia.base.org*) ok ;; *) bad "message names the variable and the URL: $ERR" ;; esac

reset_env; RPC_SEPOLIA="https://ethereum-sepolia-rpc.publicnode.com"
guard_case 2 "public default RPC"
[ ! -s "$CALLS" ] && ok || bad "public RPC must not be contacted"

reset_env; STUB_CLIENT="Geth/v1.14.0-stable"
guard_case 1 "loopback that is not anvil (local node, tunnel or proxy)"
case "$ERR" in *"is not anvil"*) ok ;; *) bad "message says not anvil: $ERR" ;; esac

reset_env; STUB_CHAIN_ID=84532
guard_case 1 "anvil fork that kept the real chain id"
case "$ERR" in *"chain id 84532"*"requires 31337"*) ok ;; *) bad "message gives both ids: $ERR" ;; esac

reset_env; STUB_CHAIN_ID=84532; LOCAL_ANVIL_CHAIN_ID=84532
guard_case 0 "explicit LOCAL_ANVIL_CHAIN_ID override"

reset_env; LOCAL_ANVIL_CHAIN_ID=31337; STUB_CHAIN_ID=31338
guard_case 1 "override that does not match"

reset_env; LOCAL_ANVIL_CHAIN_ID="31337 || true"
guard_case 1 "non-numeric override"

reset_env; STUB_FAIL=1
guard_case 1 "node does not answer"

reset_env; STUB_CHAIN_ID=""
guard_case 1 "empty chain id"
unset -f cast

# --- 3. deploy.sh end to end, refused before any request -------------------------------------------------------------
if command -v forge >/dev/null && command -v cast >/dev/null; then
  OUT="$(mktemp -d)"
  ERR="$(LOCAL_ANVIL=1 OUT_DIR="$OUT" RPC_SEPOLIA="http://127.0.0.1:8545" RPC_BASE_SEPOLIA="http://127.0.0.1:x@sepolia.base.org" RPC_LASNA="http://127.0.0.1:8545" \
    "$ROOT/script/deploy.sh" breaker 2>&1 >/dev/null)"; got=$?
  [ "$got" = 2 ] && ok || bad "deploy.sh with a userinfo URL: exit $got, expected 2 ($ERR)"
  case "$ERR" in *"RPC_BASE_SEPOLIA to be exactly"*) ok ;; *) bad "deploy.sh refusal message: $ERR" ;; esac
  # The clearing and detection stacks (new ledger, vault and bindVault steps) are refused at the same point.
  for stack in clearing detection; do
    ERR="$(LOCAL_ANVIL=1 OUT_DIR="$OUT" RPC_SEPOLIA="http://127.0.0.1:8545" RPC_BASE_SEPOLIA="http://127.0.0.1:x@sepolia.base.org" RPC_LASNA="http://127.0.0.1:8545" \
      "$ROOT/script/deploy.sh" "$stack" 2>&1 >/dev/null)"; got=$?
    [ "$got" = 2 ] && [ ! -e "$OUT/$stack.env.partial" ] && ok || bad "deploy.sh $stack with a userinfo URL: exit $got, expected 2 and nothing written ($ERR)"
  done
  rm -rf "$OUT"
else
  echo "skip: deploy.sh end-to-end (forge/cast not on PATH)"
fi

# --- 4. Against a real anvil on 127.0.0.1 ------------------------------------------------------------------------------
if command -v anvil >/dev/null && command -v cast >/dev/null; then
  run_anvil() { # run_anvil <port> [anvil args...]: start it and wait until it answers
    local port="$1"; shift
    anvil --host 127.0.0.1 --port "$port" --silent "$@" >/dev/null 2>&1 &
    ANVIL_PIDS+=("$!")
    for _ in $(seq 1 50); do cast chain-id --rpc-url "http://127.0.0.1:$port" >/dev/null 2>&1 && return 0; sleep 0.1; done
    return 1
  }
  ANVIL_PIDS=()
  trap 'rm -f "$CALLS"; [ ${#ANVIL_PIDS[@]} -eq 0 ] || kill "${ANVIL_PIDS[@]}" 2>/dev/null' EXIT
  P1=$((20000 + RANDOM % 20000)); P2=$((P1 + 1))
  if run_anvil "$P1" && run_anvil "$P2" --chain-id 84532; then
    unset LOCAL_ANVIL_CHAIN_ID
    RPC_SEPOLIA="http://127.0.0.1:$P1"; RPC_BASE_SEPOLIA="http://localhost:$P1"; RPC_LASNA="http://127.0.0.1:$P1/"
    guard_case 0 "real anvil on 31337"
    RPC_BASE_SEPOLIA="http://127.0.0.1:$P2"
    guard_case 1 "real anvil started with --chain-id 84532"
  elif [ "${REQUIRE_ANVIL:-0}" = 1 ]; then
    bad "could not start anvil on ports $P1/$P2"
  else
    echo "skip: real anvil (could not start it on 127.0.0.1:$P1/$P2; set REQUIRE_ANVIL=1 to make this a failure)"
  fi
else
  echo "skip: real anvil (anvil/cast not on PATH)"
fi

# --- 5. in_range (constructor bounds) --------------------------------------------------------------------------------
inr() { if in_range "$@"; then ok; else bad "in_range should accept: $*"; fi; }
outr() { if in_range "$@"; then bad "in_range should reject: $*"; else ok; fi; }
inr 600 600 2592000; inr 3600 600 2592000; inr 2592000 600 2592000
outr 599 600 2592000; outr 2592001 600 2592000; outr 0 600 2592000
inr 8 2 8; outr 9 2 8; outr 1 2 8; inr 32 1 32; outr 33 1 32; outr 0 1 32
inr 340282366920938463463374607431768211455 1 340282366920938463463374607431768211455
outr 340282366920938463463374607431768211456 1 340282366920938463463374607431768211455
outr 99999999999999999999999999999999999999999999 1 340282366920938463463374607431768211455
outr "" 1 2; outr x 1 2; outr -1 0 2; outr 1.5 1 2; outr "1 || true" 1 2; outr 0x10 1 100
inr 0005 1 8

echo "deploy guard: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
