#!/usr/bin/env bash
# Wrackline preflight. Read-only: no key, no transaction, no state change.
#
#   script/preflight.sh origins            External facts only. Runnable before anything of ours is deployed.
#   script/preflight.sh gate               Our gate: code, immutables, and that the watch points back at it.
#   script/preflight.sh health             Our watch and gate: balance, reserves, debt, counters.
#   script/preflight.sh all                origins, then gate and health when addresses are set.
#
# Environment (all optional, defaults are the public endpoints):
#   SEPOLIA_RPC  BASE_SEPOLIA_RPC  LASNA_RPC
#   CLEARA_ADAPTER  TALOS_VAULT   origins to check (default: the pre-existing deployments)
#   WATCH   address of WracklineWatch (Lasna)
#   GATE    address of WracklineGate  (Base Sepolia)
#
# Exit status: 0 = every check passed, 1 = a check failed, 2 = usage or tooling error.
# A check that cannot run yet (nothing deployed) is reported as SKIP, never as FAIL.

set -uo pipefail

SEPOLIA_RPC="${SEPOLIA_RPC:-https://ethereum-sepolia-rpc.publicnode.com}"
BASE_SEPOLIA_RPC="${BASE_SEPOLIA_RPC:-https://sepolia.base.org}"
LASNA_RPC="${LASNA_RPC:-https://lasna-rpc.rnk.dev/}"

SYSTEM=0x8888888888888888888888888888888888888888
PROXY_BASE_SEPOLIA=0x476F44b11F5C942c58f4c8E3d0300E5710743585
# Defaults are the PRE-EXISTING deployments. For a live run export CLEARA_ADAPTER and TALOS_VAULT to the fresh ones.
CLEARA_ADAPTER="${CLEARA_ADAPTER:-0xD9cCCdDdFAf34b6F16dB33b934a03554813A7f6e}"
TALOS_VAULT="${TALOS_VAULT:-0xF161e01Ff698b0ACF5A0471E0b058dF047E46294}"
TALOS_TUSDC=0x6a6097Ef738C67373310Cc3EEBd867B9423750a3

# Event identities, derived here from signatures, never pasted.
T_CLEARA="$(cast keccak 'SettlementExecuted(bytes32,bytes32,bytes32,address,address,bytes32,address,uint256,uint64)' 2>/dev/null || true)"
T_REC="$(cast keccak 'SagaRecovered(bytes32,address,uint256,string)' 2>/dev/null || true)"
T_RB="$(cast keccak 'SagaRolledBack(bytes32,address,uint256,string)' 2>/dev/null || true)"

PASS=0; FAIL=0; SKIP=0
ok()   { printf '  PASS  %s\n' "$1"; PASS=$((PASS+1)); }
bad()  { printf '  FAIL  %s\n' "$1"; FAIL=$((FAIL+1)); }
skip() { printf '  SKIP  %s\n' "$1"; SKIP=$((SKIP+1)); }
info() { printf '        %s\n' "$1"; }
hdr()  { printf '\n== %s\n' "$1"; }

command -v cast >/dev/null 2>&1 || { echo "cast (Foundry) not found on PATH" >&2; exit 2; }

# Every chain call is bounded. A missing transaction or a stalled RPC must read as UNVERIFIED, never hang the run.
CAST_TIMEOUT="${CAST_TIMEOUT:-25}"
cast() { timeout "$CAST_TIMEOUT" "$(type -P cast)" "$@"; }
[ -n "$T_CLEARA" ] || { echo "cast keccak failed; is Foundry working?" >&2; exit 2; }

code_len() { # rpc addr -> number of runtime bytes, 0 if none or unreachable
  local c; c="$(cast code "$2" --rpc-url "$1" 2>/dev/null || true)"
  c="${c#0x}"; echo $(( ${#c} / 2 ))
}
has_topic() { # rpc addr topic0 -> 0 if runtime bytecode contains the event hash
  cast code "$2" --rpc-url "$1" 2>/dev/null | grep -qi "${3#0x}"
}
chain_is() { # rpc expected label
  local id; id="$(cast chain-id --rpc-url "$1" 2>/dev/null || true)"
  if [ "$id" = "$2" ]; then ok "$3 reachable, chain id $id"; else bad "$3: expected chain id $2, got '${id:-unreachable}'"; fi
}
is_addr() { [[ "${1:-}" =~ ^0x[0-9a-fA-F]{40}$ ]]; }

check_origins() {
  hdr "Chains"
  chain_is "$SEPOLIA_RPC" 11155111 "Ethereum Sepolia"
  chain_is "$BASE_SEPOLIA_RPC" 84532 "Base Sepolia"
  chain_is "$LASNA_RPC" 5318007 "Reactive Lasna"

  hdr "Reactive infrastructure"
  [ "$(code_len "$LASNA_RPC" $SYSTEM)" -gt 0 ] && ok "system contract has code at $SYSTEM (Lasna)" || bad "no system contract at $SYSTEM on Lasna"
  [ "$(code_len "$BASE_SEPOLIA_RPC" $PROXY_BASE_SEPOLIA)" -gt 0 ] && ok "Base Sepolia callback proxy has code ($PROXY_BASE_SEPOLIA)" || bad "no callback proxy at $PROXY_BASE_SEPOLIA on Base Sepolia"

  hdr "Real origin: Cleara SettlementAdapterV2 (Ethereum Sepolia)"
  local n; n="$(code_len "$SEPOLIA_RPC" $CLEARA_ADAPTER)"
  if [ "$n" -gt 0 ]; then
    ok "adapter has $n bytes of runtime code ($CLEARA_ADAPTER)"
    has_topic "$SEPOLIA_RPC" $CLEARA_ADAPTER "$T_CLEARA" && ok "bytecode contains the nine-field SettlementExecuted topic0 ${T_CLEARA:0:12}..." || bad "bytecode does NOT contain topic0 ${T_CLEARA:0:12}...: the signature in OriginEvents.sol is wrong"
    local tok; tok="$(cast call $CLEARA_ADAPTER 'supportedToken()(address)' --rpc-url "$SEPOLIA_RPC" 2>/dev/null || true)"
    if is_addr "$tok"; then
      local dec; dec="$(cast call "$tok" 'decimals()(uint8)' --rpc-url "$SEPOLIA_RPC" 2>/dev/null | head -1)"
      ok "supported token $tok has $dec decimals (dust floor must use these units)"
    else skip "could not read supportedToken()"; fi
    local H last; H="$(cast block-number --rpc-url "$SEPOLIA_RPC" 2>/dev/null || echo 0)"
    last="$(cast logs --address $CLEARA_ADAPTER --from-block $((H>50000?H-50000:0)) --to-block "$H" "$T_CLEARA" --rpc-url "$SEPOLIA_RPC" 2>/dev/null | grep -c blockNumber || true)"
    info "SettlementExecuted logs in the last ~50k blocks: ${last:-0}"
    info "Only the debtor can call executeSettlement, against an EIP-712 authorization from the authorizationSigner."
    info "authorizationAdmin=$(cast call $CLEARA_ADAPTER 'authorizationAdmin()(address)' --rpc-url "$SEPOLIA_RPC" 2>/dev/null)  signer=$(cast call $CLEARA_ADAPTER 'authorizationSigner()(address)' --rpc-url "$SEPOLIA_RPC" 2>/dev/null)"
    info "Status in Cleara's own docs: REPORT_ONLY. Bytecode and topic are confirmed here. Operators are not."
  else
    bad "no code at $CLEARA_ADAPTER on Sepolia: Fork A is unavailable, use the mock origin and disclose it"
  fi

  hdr "Real origin: Talos TalosSagaVault (Base Sepolia)"
  n="$(code_len "$BASE_SEPOLIA_RPC" $TALOS_VAULT)"
  if [ "$n" -gt 0 ]; then
    ok "vault has $n bytes of runtime code ($TALOS_VAULT)"
    has_topic "$BASE_SEPOLIA_RPC" $TALOS_VAULT "$T_REC" && ok "bytecode contains SagaRecovered topic0 ${T_REC:0:12}..." || bad "SagaRecovered topic0 missing from vault bytecode"
    has_topic "$BASE_SEPOLIA_RPC" $TALOS_VAULT "$T_RB" && ok "bytecode contains SagaRolledBack topic0 ${T_RB:0:12}..." || bad "SagaRolledBack topic0 missing from vault bytecode"
    info "owner=$(cast call $TALOS_VAULT 'owner()(address)' --rpc-url "$BASE_SEPOLIA_RPC" 2>/dev/null)"
    info "triggerRollback* are relayer-only, so a fresh Talos event needs the relayer key."
  else
    bad "no code at $TALOS_VAULT on Base Sepolia"
  fi

  hdr "Demo payout token (Talos tUSDC, Base Sepolia)"
  if [ "$(code_len "$BASE_SEPOLIA_RPC" $TALOS_TUSDC)" -gt 0 ]; then
    ok "tUSDC has code, decimals $(cast call $TALOS_TUSDC 'decimals()(uint8)' --rpc-url "$BASE_SEPOLIA_RPC" 2>/dev/null | head -1) (open mint, test token only)"
  else bad "no code at $TALOS_TUSDC"; fi
}

check_gate() {
  hdr "Our gate (Base Sepolia)"
  if ! is_addr "${GATE:-}"; then skip "GATE not set: nothing of ours is deployed yet. This is not a failure."; return; fi
  if [ "$(code_len "$BASE_SEPOLIA_RPC" "$GATE")" -eq 0 ]; then bad "no code at GATE=$GATE on Base Sepolia (wrong chain or wrong address)"; return; fi
  ok "gate has code ($GATE)"

  local proxy sender
  proxy="$(cast call "$GATE" '_SERVICE_PROVIDER()(address)' --rpc-url "$BASE_SEPOLIA_RPC" 2>/dev/null || true)"
  sender="$(cast call "$GATE" '_CALLBACK_SENDER()(address)' --rpc-url "$BASE_SEPOLIA_RPC" 2>/dev/null || true)"
  [ "${proxy,,}" = "${PROXY_BASE_SEPOLIA,,}" ] && ok "service provider is the Base Sepolia callback proxy" || bad "service provider is '$proxy', expected $PROXY_BASE_SEPOLIA. Immutable: redeploy."
  info "authorised callback sender (immutable): $sender"

  if is_addr "${WATCH:-}"; then
    [ "${sender,,}" = "${WATCH,,}" ] && ok "gate's callback sender equals WATCH" || bad "gate trusts $sender but WATCH is $WATCH. Every callback will be rejected. Immutable: redeploy gate and watch."
    local bound; bound="$(cast call "$WATCH" 'gate()(address)' --rpc-url "$LASNA_RPC" 2>/dev/null || true)"
    if [ "$bound" = "0x0000000000000000000000000000000000000000" ]; then bad "watch has no gate bound yet: run SetGate"
    elif [ "${bound,,}" = "${GATE,,}" ]; then ok "watch.gate() equals GATE"
    else bad "watch.gate() is $bound, expected $GATE. setGate is one-shot: redeploy the watch."; fi
  else skip "WATCH not set: cannot cross-check the binding"; fi

  local d; d="$(cast call "$PROXY_BASE_SEPOLIA" 'debt(address)(uint256)' "$GATE" --rpc-url "$BASE_SEPOLIA_RPC" 2>/dev/null | awk '{print $1}')"
  [ "${d:-1}" = "0" ] && ok "gate owes the callback proxy nothing" || bad "gate is IN DEBT (${d:-unknown}): it will receive no callbacks. Fund it (depositTo) and call coverDebt()."
}

check_health() {
  hdr "Our watch (Lasna)"
  if ! is_addr "${WATCH:-}"; then skip "WATCH not set: nothing of ours is deployed yet. This is not a failure."; return; fi
  if [ "$(code_len "$LASNA_RPC" "$WATCH")" -eq 0 ]; then bad "no code at WATCH=$WATCH on Lasna"; return; fi
  ok "watch has code ($WATCH)"

  local bal res debt
  bal="$(cast balance "$WATCH" --rpc-url "$LASNA_RPC" 2>/dev/null || echo 0)"
  res="$(cast call $SYSTEM 'reserves(address)(uint256)' "$WATCH" --rpc-url "$LASNA_RPC" 2>/dev/null | awk '{print $1}')"
  debt="$(cast call $SYSTEM 'debt(address)(uint256)' "$WATCH" --rpc-url "$LASNA_RPC" 2>/dev/null | awk '{print $1}')"
  info "balance=${bal} wei   reserves=${res:-?}   debt=${debt:-?}"
  if [ "${debt:-1}" = "0" ]; then ok "watch has zero debt"; else bad "watch is IN DEBT (${debt:-unknown}): subscriptions exist but react() will not be called. This is silent. Fund it and call coverDebt()."; fi
  if [ "${bal:-0}" = "0" ] && [ "${res:-0}" = "0" ]; then bad "watch holds no REACT at all: the first event will put it in debt"; fi

  local f
  for f in seen requested skippedUnrecognised skippedMalformed skippedDust skippedNoGate; do
    info "$f = $(cast call "$WATCH" "$f()(uint256)" --rpc-url "$LASNA_RPC" 2>/dev/null | awk '{print $1}')"
  done
  info "active = $(cast call "$WATCH" 'active()(bool)' --rpc-url "$LASNA_RPC" 2>/dev/null)"
  info "Reading the counters: seen=0 after real origin activity means the subscription is dead (debt, wrong emitter or"
  info "topic). seen>0 with requested=0 means events arrived and were skipped: read the skipped* counters."

  hdr "Our gate balance (Base Sepolia)"
  if is_addr "${GATE:-}" && [ "$(code_len "$BASE_SEPOLIA_RPC" "$GATE")" -gt 0 ]; then
    info "gate ETH balance=$(cast balance "$GATE" --rpc-url "$BASE_SEPOLIA_RPC" 2>/dev/null) wei (pays for callbacks)   releasedCount=$(cast call "$GATE" 'releasedCount()(uint256)' --rpc-url "$BASE_SEPOLIA_RPC" 2>/dev/null | awk '{print $1}')"
  else skip "GATE not set or not deployed"; fi
}

case "${1:-all}" in
  origins) check_origins ;;
  gate)    check_gate ;;
  health)  check_health ;;
  all)     check_origins; check_gate; check_health ;;
  *) echo "usage: $0 {origins|gate|health|all}" >&2; exit 2 ;;
esac

printf '\n== %d passed, %d failed, %d skipped\n' "$PASS" "$FAIL" "$SKIP"
[ "$FAIL" -eq 0 ]
