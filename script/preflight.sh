#!/usr/bin/env bash
# Wrackline preflight. Read-only: no key, no transaction, no state change.
#
#   script/preflight.sh origins            External facts only. Runnable before anything of ours is deployed.
#   script/preflight.sh gate               Our gate: code, immutables, and that the watch points back at it.
#   script/preflight.sh health             Our watch and gate: balance, reserves, debt, counters, paused.
#   script/preflight.sh breaker            A breaker or detection stack: watch active and funded, receiver bound, unfreeze
#                                          delay >= 600 s, pending owner/guardian handovers, the metric emitter's owner.
#   script/preflight.sh clearing           A clearing stack: ledger.bindVault done, vault/ledger/engine bound to each other,
#                                          limits, settlement timeout, failed epochs, the last epoch's settlement deadline.
#   script/preflight.sh all                origins, then every stack whose addresses are set.
#
# Environment (all optional, defaults are the public endpoints):
#   RPC_SEPOLIA  RPC_BASE_SEPOLIA  RPC_LASNA   (aliases: SEPOLIA_RPC, BASE_SEPOLIA_RPC, LASNA_RPC, WRACKLINE_RPC_*;
#                                              two names set to different URLs are refused)
#   CLEARA_ADAPTER  TALOS_VAULT   origins to check (default: the pre-existing deployments)
#   WATCH   address of WracklineWatch (Lasna)
#   GATE    address of WracklineGate  (Base Sepolia)
#   breaker:  BREAKER_WATCH (Lasna, BreakerWatch or DetectionWatch)  RECEIVER (Base Sepolia)  [CONTROLLER (Sepolia)]
#             [METRIC_EMITTER (Sepolia, demo)]
#   clearing: LEDGER  VAULT (Base Sepolia)  ENGINE (Lasna)
#
# Exit status: 0 = every check passed, 1 = a check failed, 2 = usage or tooling error.
# A check that cannot run yet (nothing deployed) is reported as SKIP, never as FAIL. WARN is reported and does not fail
# the run: it is state to act on (a paused handover, an epoch past its settlement deadline), not a broken binding.
# Not `set -e`: a failing check is counted and the run continues to the next one; every result is checked explicitly.

set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=lib/common.sh
source "$ROOT/script/lib/common.sh"
wl_require_bash
wl_resolve_rpcs || exit 2

SYSTEM=0x8888888888888888888888888888888888888888
PROXY_BASE_SEPOLIA=0x476F44b11F5C942c58f4c8E3d0300E5710743585
# Defaults are the PRE-EXISTING deployments. For a live run export CLEARA_ADAPTER and TALOS_VAULT to the fresh ones.
CLEARA_ADAPTER="${CLEARA_ADAPTER:-0xD9cCCdDdFAf34b6F16dB33b934a03554813A7f6e}"
TALOS_VAULT="${TALOS_VAULT:-0xF161e01Ff698b0ACF5A0471E0b058dF047E46294}"
TALOS_TUSDC=0x6a6097Ef738C67373310Cc3EEBd867B9423750a3
is_addr() { wl_is_addr "$@"; }
# Env-supplied addresses are validated before use and always quoted (X-11).
for v in CLEARA_ADAPTER TALOS_VAULT; do is_addr "${!v}" || { echo "$v must be a 0x-prefixed 20-byte address (got '${!v}')" >&2; exit 2; }; done
for v in WATCH GATE BREAKER_WATCH RECEIVER CONTROLLER METRIC_EMITTER LEDGER VAULT ENGINE; do [ -z "${!v:-}" ] || is_addr "${!v}" || { echo "$v must be a 0x-prefixed 20-byte address (got '${!v}')" >&2; exit 2; }; done

PASS=0; FAIL=0; SKIP=0; WARN=0
ok()   { printf '  PASS  %s\n' "$1"; PASS=$((PASS+1)); }
bad()  { printf '  FAIL  %s\n' "$1"; FAIL=$((FAIL+1)); }
skip() { printf '  SKIP  %s\n' "$1"; SKIP=$((SKIP+1)); }
warn() { printf '  WARN  %s\n' "$1"; WARN=$((WARN+1)); }
ZERO=0x0000000000000000000000000000000000000000
# rd <rpc> <addr> <sig> [args]: one value, without cast's annotations; empty if the read failed.
rd() { cast call "$2" "$3" "${@:4}" --rpc-url "$1" 2>/dev/null | head -1 | sed -e 's/ \[[^]]*\]//g' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//'; }
same_addr() { [ -n "$1" ] && [ "$(wl_lc "$1")" = "$(wl_lc "$2")" ]; }
info() { printf '        %s\n' "$1"; }
hdr()  { printf '\n== %s\n' "$1"; }

command -v cast >/dev/null 2>&1 || { echo "cast (Foundry) not found on PATH" >&2; exit 2; }

# Every chain call is bounded (GNU timeout, gtimeout or perl; see script/lib/common.sh). A stalled RPC must read as a
# failed check, never hang the run.
CAST_TIMEOUT="${CAST_TIMEOUT:-25}"
CAST_BIN="$(type -P cast)"
cast() { wl_timeout "$CAST_TIMEOUT" "$CAST_BIN" "$@"; }

# Event identities, derived here from signatures, never pasted.
T_CLEARA="$(cast keccak 'SettlementExecuted(bytes32,bytes32,bytes32,address,address,bytes32,address,uint256,uint64)' 2>/dev/null || true)"
T_REC="$(cast keccak 'SagaRecovered(bytes32,address,uint256,string)' 2>/dev/null || true)"
T_RB="$(cast keccak 'SagaRolledBack(bytes32,address,uint256,string)' 2>/dev/null || true)"
[ -n "$T_CLEARA" ] || { echo "cast keccak failed; is Foundry working?" >&2; exit 2; }
wl_show_rpcs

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

check_origins() {
  hdr "Chains"
  chain_is "$SEPOLIA_RPC" 11155111 "Ethereum Sepolia"
  chain_is "$BASE_SEPOLIA_RPC" 84532 "Base Sepolia"
  chain_is "$LASNA_RPC" 5318007 "Reactive Lasna"

  hdr "Reactive infrastructure"
  [ "$(code_len "$LASNA_RPC" "$SYSTEM")" -gt 0 ] && ok "system contract has code at $SYSTEM (Lasna)" || bad "no system contract at $SYSTEM on Lasna"
  [ "$(code_len "$BASE_SEPOLIA_RPC" "$PROXY_BASE_SEPOLIA")" -gt 0 ] && ok "Base Sepolia callback proxy has code ($PROXY_BASE_SEPOLIA)" || bad "no callback proxy at $PROXY_BASE_SEPOLIA on Base Sepolia"

  hdr "Real origin: Cleara SettlementAdapterV2 (Ethereum Sepolia)"
  local n; n="$(code_len "$SEPOLIA_RPC" "$CLEARA_ADAPTER")"
  if [ "$n" -gt 0 ]; then
    ok "adapter has $n bytes of runtime code ("$CLEARA_ADAPTER")"
    has_topic "$SEPOLIA_RPC" "$CLEARA_ADAPTER" "$T_CLEARA" && ok "bytecode contains the nine-field SettlementExecuted topic0 ${T_CLEARA:0:12}..." || bad "bytecode does NOT contain topic0 ${T_CLEARA:0:12}...: the signature in OriginEvents.sol is wrong"
    local tok; tok="$(cast call "$CLEARA_ADAPTER" 'supportedToken()(address)' --rpc-url "$SEPOLIA_RPC" 2>/dev/null || true)"
    if is_addr "$tok"; then
      local dec; dec="$(cast call "$tok" 'decimals()(uint8)' --rpc-url "$SEPOLIA_RPC" 2>/dev/null | head -1)"
      ok "supported token $tok has $dec decimals (dust floor must use these units)"
    else skip "could not read supportedToken()"; fi
    local H last; H="$(cast block-number --rpc-url "$SEPOLIA_RPC" 2>/dev/null || echo 0)"; wl_is_uint "$H" || H=0
    last="$(cast logs --address "$CLEARA_ADAPTER" --from-block $((H>50000?H-50000:0)) --to-block "$H" "$T_CLEARA" --rpc-url "$SEPOLIA_RPC" 2>/dev/null | grep -c blockNumber || true)"
    info "SettlementExecuted logs in the last ~50k blocks: ${last:-0}"
    info "Only the debtor can call executeSettlement, against an EIP-712 authorization from the authorizationSigner."
    info "authorizationAdmin=$(cast call "$CLEARA_ADAPTER" 'authorizationAdmin()(address)' --rpc-url "$SEPOLIA_RPC" 2>/dev/null)  signer=$(cast call "$CLEARA_ADAPTER" 'authorizationSigner()(address)' --rpc-url "$SEPOLIA_RPC" 2>/dev/null)"
    info "Status in Cleara's own docs: REPORT_ONLY. Bytecode and topic are confirmed here. Operators are not."
  else
    bad "no code at $CLEARA_ADAPTER on Sepolia: Fork A is unavailable, use the mock origin and disclose it"
  fi

  hdr "Real origin: Talos TalosSagaVault (Base Sepolia)"
  n="$(code_len "$BASE_SEPOLIA_RPC" "$TALOS_VAULT")"
  if [ "$n" -gt 0 ]; then
    ok "vault has $n bytes of runtime code ("$TALOS_VAULT")"
    has_topic "$BASE_SEPOLIA_RPC" "$TALOS_VAULT" "$T_REC" && ok "bytecode contains SagaRecovered topic0 ${T_REC:0:12}..." || bad "SagaRecovered topic0 missing from vault bytecode"
    has_topic "$BASE_SEPOLIA_RPC" "$TALOS_VAULT" "$T_RB" && ok "bytecode contains SagaRolledBack topic0 ${T_RB:0:12}..." || bad "SagaRolledBack topic0 missing from vault bytecode"
    info "owner=$(cast call "$TALOS_VAULT" 'owner()(address)' --rpc-url "$BASE_SEPOLIA_RPC" 2>/dev/null)"
    info "triggerRollback* are relayer-only, so a fresh Talos event needs the relayer key."
  else
    bad "no code at $TALOS_VAULT on Base Sepolia"
  fi

  hdr "Demo payout token (Talos tUSDC, Base Sepolia)"
  if [ "$(code_len "$BASE_SEPOLIA_RPC" "$TALOS_TUSDC")" -gt 0 ]; then
    ok "tUSDC has code, decimals $(cast call "$TALOS_TUSDC" 'decimals()(uint8)' --rpc-url "$BASE_SEPOLIA_RPC" 2>/dev/null | head -1) (open mint, test token only)"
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
  [ "$(wl_lc "$proxy")" = "$(wl_lc "$PROXY_BASE_SEPOLIA")" ] && ok "service provider is the Base Sepolia callback proxy" || bad "service provider is '$proxy', expected $PROXY_BASE_SEPOLIA. Immutable: redeploy."
  info "authorised callback sender (immutable): $sender"

  if is_addr "${WATCH:-}"; then
    [ "$(wl_lc "$sender")" = "$(wl_lc "$WATCH")" ] && ok "gate's callback sender equals WATCH" || bad "gate trusts $sender but WATCH is $WATCH. Every callback will be rejected. Immutable: redeploy gate and watch."
    local bound; bound="$(cast call "$WATCH" 'gate()(address)' --rpc-url "$LASNA_RPC" 2>/dev/null || true)"
    if [ "$bound" = "0x0000000000000000000000000000000000000000" ]; then bad "watch has no gate bound yet: run SetGate"
    elif [ "$(wl_lc "$bound")" = "$(wl_lc "$GATE")" ]; then ok "watch.gate() equals GATE"
    else bad "watch.gate() is $bound, expected $GATE. setGate is one-shot: redeploy the watch."; fi
  else skip "WATCH not set: cannot cross-check the binding"; fi

  local d; d="$(cast call "$PROXY_BASE_SEPOLIA" 'debt(address)(uint256)' "$GATE" --rpc-url "$BASE_SEPOLIA_RPC" 2>/dev/null | awk '{print $1}')"
  [ "${d:-1}" = "0" ] && ok "gate owes the callback proxy nothing" || bad "gate is IN DEBT (${d:-unknown}): it will receive no callbacks. Fund it (depositTo) and call coverDebt()."

  # The post-audit gate (C-05, C-14): proofs and release, a reclaim-delay floor of 600 s.
  local floor delay
  floor="$(rd "$BASE_SEPOLIA_RPC" "$GATE" 'MIN_RECLAIM_DELAY_FLOOR()(uint64)')"
  if [ -z "$floor" ]; then
    bad "gate has no MIN_RECLAIM_DELAY_FLOOR(): it is a PRE-AUDIT gate (the callback pays directly, ids are not sponsor-bound). Redeploy it and its watch."
  else
    ok "gate is the post-audit version (proofs and release; MIN_RECLAIM_DELAY_FLOOR $floor s)"
    delay="$(rd "$BASE_SEPOLIA_RPC" "$GATE" 'MIN_RECLAIM_DELAY()(uint64)')"
    wl_is_uint "$delay" && wl_uint_ge "$delay" 600 && ok "minimum reclaim delay is $delay s (at least 600)" || bad "minimum reclaim delay is '${delay:-unreadable}', below 600 s"
    info "after an origin event's callback (Proven), someone must send release(commitmentId, eventId): script/Release.s.sol"
  fi
}

check_health() {
  hdr "Our watch (Lasna)"
  if ! is_addr "${WATCH:-}"; then skip "WATCH not set: nothing of ours is deployed yet. This is not a failure."; return; fi
  if [ "$(code_len "$LASNA_RPC" "$WATCH")" -eq 0 ]; then bad "no code at WATCH=$WATCH on Lasna"; return; fi
  ok "watch has code ($WATCH)"

  local bal res debt
  bal="$(cast balance "$WATCH" --rpc-url "$LASNA_RPC" 2>/dev/null || echo 0)"
  res="$(cast call "$SYSTEM" 'reserves(address)(uint256)' "$WATCH" --rpc-url "$LASNA_RPC" 2>/dev/null | awk '{print $1}')"
  debt="$(cast call "$SYSTEM" 'debt(address)(uint256)' "$WATCH" --rpc-url "$LASNA_RPC" 2>/dev/null | awk '{print $1}')"
  info "balance=${bal} wei   reserves=${res:-?}   debt=${debt:-?}"
  if [ "${debt:-1}" = "0" ]; then ok "watch has zero debt"; else bad "watch is IN DEBT (${debt:-unknown}): subscriptions exist but react() will not be called. This is silent. Fund it and call coverDebt()."; fi
  if [ "${bal:-0}" = "0" ] && [ "${res:-0}" = "0" ]; then bad "watch holds no REACT at all: the first event will put it in debt"; fi

  local f
  for f in seen requested skippedUnrecognised skippedMalformed skippedDust skippedNoGate skippedPaused; do
    info "$f = $(cast call "$WATCH" "$f()(uint256)" --rpc-url "$LASNA_RPC" 2>/dev/null | awk '{print $1}')"
  done
  local active; active="$(rd "$LASNA_RPC" "$WATCH" 'active()(bool)')"
  if [ "$active" = true ]; then ok "watch is active (subscribed)"
  elif [ "$active" = false ]; then bad "watch is PAUSED: it is unsubscribed and receives nothing; events meanwhile are not replayed. The owner calls resume()."
  else bad "could not read watch.active()"; fi
  info "Reading the counters: seen=0 after real origin activity means the subscription is dead (debt, wrong emitter or"
  info "topic). seen>0 with requested=0 means events arrived and were skipped: read the skipped* counters."

  hdr "Our gate balance (Base Sepolia)"
  if is_addr "${GATE:-}" && [ "$(code_len "$BASE_SEPOLIA_RPC" "$GATE")" -gt 0 ]; then
    info "gate ETH balance=$(cast balance "$GATE" --rpc-url "$BASE_SEPOLIA_RPC" 2>/dev/null) wei (pays for callbacks)   releasedCount=$(cast call "$GATE" 'releasedCount()(uint256)' --rpc-url "$BASE_SEPOLIA_RPC" 2>/dev/null | awk '{print $1}')"
  else skip "GATE not set or not deployed"; fi
}

check_breaker() {
  hdr "Breaker / detection stack"
  if ! is_addr "${BREAKER_WATCH:-}" || ! is_addr "${RECEIVER:-}"; then skip "BREAKER_WATCH and RECEIVER not set: no breaker to check. This is not a failure."; return; fi
  if [ "$(code_len "$LASNA_RPC" "$BREAKER_WATCH")" -eq 0 ]; then bad "no code at BREAKER_WATCH=$BREAKER_WATCH on Lasna"; return; fi
  local active debt sender delay pend owner pown
  active="$(rd "$LASNA_RPC" "$BREAKER_WATCH" 'active()(bool)')"
  if [ "$active" = true ]; then ok "breaker watch is active"
  elif [ "$active" = false ]; then bad "breaker watch is PAUSED: a trip or breach freezes nothing until the owner resumes it"
  else bad "could not read active() on the breaker watch (a pre-audit watch has none: redeploy)"; fi
  [ "$(rd "$LASNA_RPC" "$BREAKER_WATCH" 'destinationsSet()(bool)')" = true ] && ok "destinations are set" || bad "destinations not set: every decision is skipped"
  debt="$(rd "$LASNA_RPC" "$SYSTEM" 'debt(address)(uint256)' "$BREAKER_WATCH")"
  [ "$debt" = 0 ] && ok "breaker watch owes no REACT" || bad "breaker watch is IN DEBT (${debt:-unknown}): it receives nothing, silently"
  if [ "$(code_len "$BASE_SEPOLIA_RPC" "$RECEIVER")" -eq 0 ]; then bad "no code at RECEIVER=$RECEIVER on Base Sepolia"; return; fi
  sender="$(rd "$BASE_SEPOLIA_RPC" "$RECEIVER" '_CALLBACK_SENDER()(address)')"
  same_addr "$sender" "$BREAKER_WATCH" && ok "receiver trusts exactly the breaker watch" || bad "receiver trusts '$sender', not $BREAKER_WATCH: every freeze is rejected. Immutable: redeploy."
  delay="$(rd "$BASE_SEPOLIA_RPC" "$RECEIVER" 'UNFREEZE_DELAY()(uint64)')"
  wl_is_uint "$delay" && wl_uint_ge "$delay" 600 && ok "unfreeze delay is $delay s (at least 600)" || bad "unfreeze delay is '${delay:-unreadable}', below 600 s (pre-audit receiver: redeploy)"
  pend="$(rd "$BASE_SEPOLIA_RPC" "$RECEIVER" 'pendingGuardian()(address)')"
  if [ "$pend" = "$ZERO" ]; then ok "no guardian handover pending on the receiver"
  elif is_addr "$pend"; then warn "guardian handover pending to $pend: the guardian stays $(rd "$BASE_SEPOLIA_RPC" "$RECEIVER" 'guardian()(address)') until it calls acceptGuardian()"
  else bad "could not read pendingGuardian() on the receiver (pre-audit receiver: redeploy)"; fi
  if is_addr "${CONTROLLER:-}"; then
    owner="$(rd "$SEPOLIA_RPC" "$CONTROLLER" 'owner()(address)')"; pown="$(rd "$SEPOLIA_RPC" "$CONTROLLER" 'pendingOwner()(address)')"
    info "controller owner $owner"
    if [ "$pown" = "$ZERO" ]; then ok "no ownership handover pending on the controller"
    elif is_addr "$pown"; then warn "ownership handover pending to $pown: nothing changes until it calls acceptOwnership()"
    else bad "could not read pendingOwner() on the controller (pre-audit controller: redeploy)"; fi
  fi
  if is_addr "${METRIC_EMITTER:-}"; then
    owner="$(rd "$SEPOLIA_RPC" "$METRIC_EMITTER" 'OWNER()(address)')"
    if is_addr "$owner"; then ok "metric emitter is owner-only; only $owner can emit (any other sender reverts NotOwner)"
    else warn "metric emitter has no OWNER(): anyone who can emit its event can trip the scope (audit C-09)"; fi
  fi
}

check_clearing() {
  hdr "Clearing stack"
  if ! is_addr "${LEDGER:-}" || ! is_addr "${VAULT:-}" || ! is_addr "${ENGINE:-}"; then skip "LEDGER, VAULT and ENGINE not set: no clearing stack to check. This is not a failure."; return; fi
  local bound vledger vtok ltok stl emax lmax min failed debt epoch last closed settled unwound at now
  bound="$(rd "$BASE_SEPOLIA_RPC" "$LEDGER" 'vault()(address)')"
  if same_addr "$bound" "$VAULT"; then ok "ledger is bound to the vault (bindVault)"
  elif [ "$bound" = "$ZERO" ]; then bad "ledger has NO vault bound: every register reverts VaultNotBound. The ledger's deployer calls bindVault($VAULT)."
  elif is_addr "$bound"; then bad "ledger is bound to $bound, not VAULT=$VAULT. bindVault is one-shot: redeploy."
  else bad "could not read ledger.vault() (a pre-audit ledger has none: redeploy)"; fi
  vledger="$(rd "$BASE_SEPOLIA_RPC" "$VAULT" 'LEDGER()(address)')"
  same_addr "$vledger" "$LEDGER" && ok "vault locks collateral only for this ledger" || bad "vault.LEDGER() is '$vledger', not $LEDGER"
  vtok="$(rd "$BASE_SEPOLIA_RPC" "$VAULT" 'TOKEN()(address)')"; ltok="$(rd "$BASE_SEPOLIA_RPC" "$LEDGER" 'TOKEN()(address)')"
  same_addr "$vtok" "$ltok" && ok "vault and ledger share the token $vtok" || bad "vault token '$vtok' differs from ledger token '$ltok'"
  same_addr "$(rd "$LASNA_RPC" "$ENGINE" 'LEDGER()(address)')" "$LEDGER" && same_addr "$(rd "$LASNA_RPC" "$ENGINE" 'VAULT()(address)')" "$VAULT" && ok "engine watches this ledger and settles into this vault" || bad "engine is bound to another ledger or vault"
  same_addr "$(rd "$BASE_SEPOLIA_RPC" "$VAULT" '_CALLBACK_SENDER()(address)')" "$ENGINE" && ok "vault trusts exactly this engine" || bad "vault does not trust ENGINE=$ENGINE: every settlement is rejected"
  stl="$(rd "$BASE_SEPOLIA_RPC" "$VAULT" 'SETTLEMENT_TIMEOUT()(uint64)')"
  wl_is_uint "$stl" && wl_uint_ge "$stl" 600 && wl_uint_ge 2592000 "$stl" && ok "settlement deadline $stl s: after a close, anyone may unwind an unsettled epoch" || bad "SETTLEMENT_TIMEOUT '${stl:-unreadable}' outside 600..2592000 s"
  emax="$(rd "$LASNA_RPC" "$ENGINE" 'MAX_PARTICIPANTS()(uint256)')"; lmax="$(rd "$BASE_SEPOLIA_RPC" "$LEDGER" 'MAX_PARTICIPANTS()(uint256)')"
  wl_is_uint "$emax" && wl_is_uint "$lmax" && wl_uint_ge "$emax" "$lmax" && ok "engine clears up to $emax participants, at least the ledger's $lmax" || bad "engine MAX_PARTICIPANTS '$emax' is below the ledger's '$lmax': a full epoch would fail"
  min="$(rd "$BASE_SEPOLIA_RPC" "$LEDGER" 'MIN_AMOUNT()(uint256)')"; info "smallest obligation: ${min:-?} token units. Debtors deposit into the vault BEFORE registering."
  failed="$(rd "$LASNA_RPC" "$ENGINE" 'epochsFailed()(uint256)')"
  if [ "$failed" = 0 ]; then ok "no epoch has failed"; elif wl_is_uint "$failed"; then warn "$failed epoch(s) failed on the engine: nothing was netted in them and their locks are returned"; else bad "could not read epochsFailed()"; fi
  debt="$(rd "$LASNA_RPC" "$SYSTEM" 'debt(address)(uint256)' "$ENGINE")"
  [ "$debt" = 0 ] && ok "engine owes no REACT" || bad "engine is IN DEBT (${debt:-unknown}): closed epochs never clear"
  debt="$(rd "$BASE_SEPOLIA_RPC" "$PROXY_BASE_SEPOLIA" 'debt(address)(uint256)' "$VAULT")"
  [ "$debt" = 0 ] && ok "vault owes the callback proxy nothing" || bad "vault is IN DEBT at the callback proxy (${debt:-unknown}): no settlement lands"
  # The most recently closed epoch: has its settlement deadline passed without a settlement?
  epoch="$(rd "$BASE_SEPOLIA_RPC" "$LEDGER" 'epoch()(uint256)')"
  if wl_is_uint "$epoch" && [ "$epoch" != 0 ]; then
    last=$((epoch - 1))
    closed="$(rd "$BASE_SEPOLIA_RPC" "$VAULT" 'closedAt(uint256)(uint64)' "$last")"; settled="$(rd "$BASE_SEPOLIA_RPC" "$VAULT" 'settled(uint256)(bool)' "$last")"
    unwound="$(rd "$BASE_SEPOLIA_RPC" "$VAULT" 'unwound(uint256)(bool)' "$last")"; at="$(rd "$BASE_SEPOLIA_RPC" "$VAULT" 'unwindableAt(uint256)(uint64)' "$last")"
    now="$(cast block latest --field timestamp --rpc-url "$BASE_SEPOLIA_RPC" 2>/dev/null | tr -d '[:space:]')"
    if [ "$settled" = true ]; then ok "epoch $last settled"
    elif [ "$unwound" = true ]; then warn "epoch $last was unwound: its settlement never landed, every lock was returned"
    elif wl_is_uint "$now" && wl_is_uint "$at" && [ "$at" != 0 ] && wl_uint_ge "$now" "$at"; then warn "epoch $last is past its settlement deadline ($at) and unsettled: anyone may unwind($last) to return its locks"
    else info "epoch $last closed at ${closed:-?}, not settled yet (unwindable from ${at:-?})"; fi
  else
    info "no epoch closed yet"
  fi
}

case "${1:-all}" in
  origins)  check_origins ;;
  gate)     check_gate ;;
  health)   check_health ;;
  breaker)  check_breaker ;;
  clearing) check_clearing ;;
  all)      check_origins; check_gate; check_health; check_breaker; check_clearing ;;
  *) echo "usage: $0 {origins|gate|health|breaker|clearing|all}" >&2; exit 2 ;;
esac

printf '\n== %d passed, %d failed, %d skipped, %d warnings\n' "$PASS" "$FAIL" "$SKIP" "$WARN"
[ "$FAIL" -eq 0 ]
