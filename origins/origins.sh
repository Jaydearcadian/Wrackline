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
#   RPC_SEPOLIA [public]  RPC_BASE_SEPOLIA [public]   (aliases SEPOLIA_RPC, BASE_SEPOLIA_RPC, WRACKLINE_RPC_*)
#   ACCOUNT [wrackline]               keystore of the deployer. It is also admin, debtor, Talos agent and relayer.
#   SIGNER_ACCOUNT [wrackline-signer] keystore of Cleara's authorizationSigner. Holds no funds, only signs.
#   PASSWORD_FILE                     deployer keystore password file: outside the repo, mode 600 or 400
#   SIGNER_PASSWORD_FILE              signer keystore password file [PASSWORD_FILE, with a warning]
#   CREDITOR                          Cleara creditor (must differ from the debtor). cleara-settle only.
#   DEPLOY_FILE [origins/deployments/live.env]   where addresses are recorded
#   CAST_TIMEOUT [60] reads   SEND_TIMEOUT [90] broadcast   RECEIPT_TIMEOUT [300] mining   FORGE_TIMEOUT [600] deploys
#
# Safety:
#   - Before any command that signs, the RPC must report the expected chain id (Sepolia 11155111, Base Sepolia 84532).
#   - cleara-settle never signs a digest the RPC supplies: it computes the EIP-712 digest locally from the adapter
#     address, the chain id and the fields, compares it with the adapter's authorizationDigest(), and refuses on any
#     difference. It also checks the adapter's signer and token immutables first.
#   - A key is never read into a variable or printed. cast reads the keystore itself; only the password FILE path is
#     passed. Read-only commands (status, usage) unlock no keystore.
#   - Every transaction is sent with --async; its hash is printed before the receipt wait. If the wait times out the
#     script exits 3 with the hash, because the transaction may still mine. Check it before re-running.
# Exit status: 0 ok, 1 failed check or transaction, 2 usage or setup error, 3 sent but outcome unknown (timeout).

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../script/lib/common.sh
source "$ROOT/../script/lib/common.sh"

SETTLEMENT_TYPE='SettlementAuthorization(bytes32 obligationId,bytes32 settlementId,bytes32 residualId,address debtor,address creditor,bytes32 assetClassId,address token,uint256 amount,uint64 expiresAt)'
EIP712_DOMAIN_TYPE='EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)'
CLEARA_DOMAIN_NAME='Cleara Settlement Adapter'   # vendor/cleara/SettlementAdapterV2.sol constructor: EIP712(name, version)
CLEARA_DOMAIN_VERSION='2'

# cleara_digest <chain id> <adapter> <obligation> <settlement> <residual> <debtor> <creditor> <asset> <token> <amount>
#               <expiresAt>: the EIP-712 digest SettlementAdapterV2.authorizationDigest() must return, computed here with
# cast only (offline): keccak256(0x1901 || domainSeparator || hashStruct(SettlementAuthorization)).
cleara_digest() {
  local chain="$1" adapter="$2" dom struct
  shift 2
  dom="$(cast keccak "$(cast abi-encode 'f(bytes32,bytes32,bytes32,uint256,address)' \
    "$(cast keccak "$EIP712_DOMAIN_TYPE")" "$(cast keccak "$CLEARA_DOMAIN_NAME")" "$(cast keccak "$CLEARA_DOMAIN_VERSION")" "$chain" "$adapter")")" || return 1
  struct="$(cast keccak "$(cast abi-encode 'f(bytes32,bytes32,bytes32,bytes32,address,address,bytes32,address,uint256,uint64)' \
    "$(cast keccak "$SETTLEMENT_TYPE")" "$@")")" || return 1
  cast keccak "$(cast concat-hex 0x1901 "$dom" "$struct")"
}

# same_digest <a> <b>: both are 32-byte hex and equal (case-insensitive).
same_digest() { wl_is_hash "$1" && wl_is_hash "$2" && [ "$(wl_lc "$1")" = "$(wl_lc "$2")" ]; }

# Sourced (by test/scripts/test-script-guards.sh): define the functions above and stop.
if [ "${BASH_SOURCE[0]}" != "$0" ]; then return 0; fi

set -euo pipefail
umask 077
wl_require_bash
wl_need cast forge || exit 2
wl_resolve_rpcs || exit 2
ACCOUNT="${ACCOUNT:-wrackline}"
SIGNER_ACCOUNT="${SIGNER_ACCOUNT:-wrackline-signer}"
DEPLOY_FILE="${DEPLOY_FILE:-$ROOT/deployments/live.env}"
TXLOG="$(dirname "$DEPLOY_FILE")/txlog.md"
CAST_TIMEOUT="${CAST_TIMEOUT:-60}"; SEND_TIMEOUT="${SEND_TIMEOUT:-90}"; RECEIPT_TIMEOUT="${RECEIPT_TIMEOUT:-300}"; FORGE_TIMEOUT="${FORGE_TIMEOUT:-600}"
CAST_BIN="$(type -P cast)"; FORGE_BIN="$(type -P forge)"
cast() { wl_timeout "$CAST_TIMEOUT" "$CAST_BIN" "$@"; }

log() { printf '%s\n' "$*" >&2; }
get() { [ -f "$DEPLOY_FILE" ] || return 0; grep -E "^$1=" "$DEPLOY_FILE" | tail -1 | cut -d= -f2- || true; }
put() {
  local k; k="$(printf '%s' "$1" | tr -c 'A-Za-z0-9_' '_')"   # a shell variable name cannot contain a hyphen
  mkdir -p "$(dirname "$DEPLOY_FILE")"; touch "$DEPLOY_FILE"
  { grep -vE "^${k}=" "$DEPLOY_FILE" || true; printf '%s=%s\n' "$k" "$2"; } > "$DEPLOY_FILE.tmp"
  mv "$DEPLOY_FILE.tmp" "$DEPLOY_FILE"
}
need() { local v; v="$(get "$1")"; [ -n "$v" ] || { echo "$1 not recorded in $DEPLOY_FILE. Run the deploy step first." >&2; exit 1; }; printf '%s\n' "$v"; }
need_code() { # <rpc> <address> <what>: the address has runtime code on this chain
  local c; c="$(cast code "$2" --rpc-url "$1")" || { echo "could not read code at $2 ($3)" >&2; exit 1; }
  [ "${#c}" -gt 2 ] || { echo "no code at $2 ($3) on this chain: wrong chain or address. Nothing was signed." >&2; exit 1; }
}
record() {
  [ -f "$TXLOG" ] || printf '| time (UTC) | what | chain | tx / address |\n|---|---|---|---|\n' > "$TXLOG"
  printf '| %s | %s | %s | %s |\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(wl_table_cell "$1")" "$(wl_table_cell "$2")" "$(wl_table_cell "$3")" >> "$TXLOG"
}

# Keystores are unlocked only by the commands that sign (X-07).
setup_deployer() {
  PASSWORD_FILE="${PASSWORD_FILE:?set PASSWORD_FILE to the deployer keystore password file}"
  wl_check_secret_file PASSWORD_FILE "$PASSWORD_FILE" "$ROOT/.." || exit 2
  auth=(--account "$ACCOUNT" --password-file "$PASSWORD_FILE")
  ME="$(cast wallet address "${auth[@]}")"
}
setup_signer() {
  if [ -z "${SIGNER_PASSWORD_FILE:-}" ]; then
    log "warning: SIGNER_PASSWORD_FILE not set; the deployer's PASSWORD_FILE also unlocks the signer keystore. Use a separate file."
    SIGNER_PASSWORD_FILE="$PASSWORD_FILE"
  fi
  wl_check_secret_file SIGNER_PASSWORD_FILE "$SIGNER_PASSWORD_FILE" "$ROOT/.." || exit 2
  sauth=(--account "$SIGNER_ACCOUNT" --password-file "$SIGNER_PASSWORD_FILE")
  SIGNER="$(cast wallet address "${sauth[@]}")"
  [ "$(wl_lc "$SIGNER")" != "$(wl_lc "$ME")" ] || { echo "Cleara requires admin != signer" >&2; exit 2; }
}
need_creditor() {
  CREDITOR="${CREDITOR:?set CREDITOR to a funded-or-not address that is not the deployer}"
  wl_is_addr "$CREDITOR" || { echo "CREDITOR is not an address" >&2; exit 2; }
  [ "$(wl_lc "$CREDITOR")" != "$(wl_lc "$ME")" ] || { echo "CREDITOR must differ from the debtor (the deployer)" >&2; exit 2; }
}
need_label() { wl_is_label "$1" || { echo "label must be 1-64 characters of A-Z a-z 0-9 . _ - (got '$1')" >&2; exit 2; }; }

# send <rpc> <to> <sig> [args...] -> prints the tx hash; fails unless the receipt status is 1 (X-08).
send() {
  local rpc="$1"; shift
  local out rc=0 h st
  out="$(wl_timeout "$SEND_TIMEOUT" "$CAST_BIN" send --async --rpc-url "$rpc" "${auth[@]}" "$@")" || rc=$?
  if [ "$rc" -ne 0 ]; then
    if wl_timed_out "$rc"; then echo "cast send timed out after ${SEND_TIMEOUT}s: $2. It may have been broadcast; check the deployer's latest transaction before re-running." >&2; exit 3; fi
    echo "cast send failed: $2" >&2; exit 1
  fi
  h="$(printf '%s' "$out" | tr -d '[:space:]')"
  wl_is_hash "$h" || { echo "cast send returned no transaction hash: $(printf '%s' "$out" | head -c 120)" >&2; exit 1; }
  log "sent $h ($2), waiting up to ${RECEIPT_TIMEOUT}s for the receipt"
  rc=0; st="$(wl_timeout "$RECEIPT_TIMEOUT" "$CAST_BIN" receipt "$h" status --rpc-url "$rpc")" || rc=$?
  if [ "$rc" -ne 0 ]; then
    if wl_timed_out "$rc"; then echo "TIMEOUT: $h was broadcast but has no receipt after ${RECEIPT_TIMEOUT}s. It may still mine. Check it before re-running; a re-run sends it again." >&2; exit 3; fi
    echo "could not read the receipt of $h. Check it before re-running." >&2; exit 3
  fi
  case "$st" in 1|0x1|true|"1 (success)") ;; *) echo "tx $h did not succeed (status $st)" >&2; exit 1 ;; esac
  printf '%s\n' "$h"
}
call() { cast call "$@"; }

# deploy <profile> <rpc> <path:Name> [constructor args...] -> prints "address txhash". forge's stderr is kept (X-08).
deploy() {
  local profile="$1" rpc="$2" target="$3"; shift 3
  local args=(); [ $# -gt 0 ] && args=(--constructor-args "$@")
  local out rc=0 a h
  out="$(wl_timeout "$FORGE_TIMEOUT" env FOUNDRY_PROFILE="$profile" "$FORGE_BIN" create --root "$ROOT" --rpc-url "$rpc" "${auth[@]}" --broadcast --json "$target" ${args[@]+"${args[@]}"})" || rc=$?
  if [ "$rc" -ne 0 ]; then
    if wl_timed_out "$rc"; then echo "forge create timed out after ${FORGE_TIMEOUT}s for $target. It may have been broadcast: check the deployer's latest transaction before re-running." >&2; exit 3; fi
    echo "forge create failed for $target (see forge's output above)" >&2; exit 1
  fi
  a="$(wl_json_field "$out" deployedTo)"; h="$(wl_json_field "$out" transactionHash)"
  wl_is_addr "$a" && wl_is_hash "$h" || { echo "forge create for $target returned no address/hash" >&2; exit 1; }
  printf '%s %s\n' "$a" "$h"
}

cmd="${1:-}"; shift || true
case "$cmd" in

deploy-cleara)
  wl_show_rpcs
  wl_expect_chain "$RPC_SEPOLIA" 11155111 RPC_SEPOLIA || exit 1
  setup_deployer; setup_signer
  "$ROOT/build.sh" >/dev/null
  log "deployer/admin/debtor: $ME   signer: $SIGNER"
  out="$(deploy cleara "$RPC_SEPOLIA" vendor/cleara/MockERC20.sol:MockERC20)"; read -r token ttx <<<"$out"
  log "Cleara MockERC20            $token  ($ttx)"
  out="$(deploy cleara "$RPC_SEPOLIA" vendor/cleara/SettlementAdapterV2.sol:SettlementAdapterV2 "$ME" "$SIGNER" "$token")"; read -r adapter atx <<<"$out"
  log "Cleara SettlementAdapterV2  $adapter  ($atx)"
  [ "$(call "$adapter" 'authorizationAdmin()(address)' --rpc-url "$RPC_SEPOLIA")" = "$(cast to-check-sum-address "$ME")" ] || { echo "admin readback mismatch" >&2; exit 1; }
  [ "$(call "$adapter" 'authorizationSigner()(address)' --rpc-url "$RPC_SEPOLIA")" = "$(cast to-check-sum-address "$SIGNER")" ] || { echo "signer readback mismatch" >&2; exit 1; }
  [ "$(call "$adapter" 'supportedToken()(address)' --rpc-url "$RPC_SEPOLIA")" = "$(cast to-check-sum-address "$token")" ] || { echo "token readback mismatch" >&2; exit 1; }
  put CLEARA_TOKEN "$token"; put CLEARA_ADAPTER "$adapter"; put CLEARA_ADAPTER_TX "$atx"
  record "Cleara MockERC20" "sepolia" "$token $ttx"; record "Cleara SettlementAdapterV2" "sepolia" "$adapter $atx"
  echo "CLEARA_ADAPTER=$adapter"
  ;;

deploy-talos)
  wl_show_rpcs
  wl_expect_chain "$RPC_BASE_SEPOLIA" 84532 RPC_BASE_SEPOLIA || exit 1
  setup_deployer
  "$ROOT/build.sh" >/dev/null
  out="$(deploy talos "$RPC_BASE_SEPOLIA" vendor/talos/TestUsdc.sol:TestUsdc)"; read -r usdc utx <<<"$out"
  log "Talos TestUsdc          $usdc  ($utx)"
  out="$(deploy talos "$RPC_BASE_SEPOLIA" vendor/talos/TalosSagaVault.sol:TalosSagaVault)"; read -r vault vtx <<<"$out"
  log "Talos TalosSagaVault    $vault  ($vtx)"
  [ "$(call "$vault" 'owner()(address)' --rpc-url "$RPC_BASE_SEPOLIA")" = "$(cast to-check-sum-address "$ME")" ] || { echo "owner readback mismatch" >&2; exit 1; }
  [ "$(call "$vault" 'isRelayer(address)(bool)' "$ME" --rpc-url "$RPC_BASE_SEPOLIA")" = "true" ] || { echo "deployer is not relayer" >&2; exit 1; }
  put TALOS_TOKEN "$usdc"; put TALOS_VAULT "$vault"; put TALOS_VAULT_TX "$vtx"
  record "Talos TestUsdc" "base-sepolia" "$usdc $utx"; record "Talos TalosSagaVault" "base-sepolia" "$vault $vtx"
  echo "TALOS_VAULT=$vault"
  ;;

cleara-settle)
  label="${1:?label required}"; amount="${2:-340000000000000000000000}"   # default 340,000 x 1e18, Cleara's demo figure
  need_label "$label"; wl_is_uint "$amount" || { echo "amount must be a whole number of base units" >&2; exit 2; }
  adapter="$(need CLEARA_ADAPTER)"; token="$(need CLEARA_TOKEN)"
  wl_is_addr "$adapter" && wl_is_addr "$token" || { echo "recorded CLEARA_ADAPTER/CLEARA_TOKEN are not addresses" >&2; exit 1; }
  wl_show_rpcs
  wl_expect_chain "$RPC_SEPOLIA" 11155111 RPC_SEPOLIA || exit 1
  need_code "$RPC_SEPOLIA" "$adapter" "Cleara adapter"; need_code "$RPC_SEPOLIA" "$token" "Cleara token"
  setup_deployer; setup_signer; need_creditor
  [ "$(wl_lc "$(call "$adapter" 'authorizationSigner()(address)' --rpc-url "$RPC_SEPOLIA")")" = "$(wl_lc "$SIGNER")" ] || { echo "the adapter's authorizationSigner is not $SIGNER_ACCOUNT ($SIGNER). Nothing was signed." >&2; exit 1; }
  [ "$(wl_lc "$(call "$adapter" 'supportedToken()(address)' --rpc-url "$RPC_SEPOLIA")")" = "$(wl_lc "$token")" ] || { echo "the adapter's supportedToken is not the recorded CLEARA_TOKEN. Nothing was signed." >&2; exit 1; }
  obligation="$(cast keccak "wrackline-cleara-$label")"
  settlement="$(cast keccak "settlement-$label")"; residual="$(cast keccak "residual-$label")"; asset="$(cast keccak "USD")"
  exp=$(( $(date +%s) + 86400 ))
  fields=("$obligation" "$settlement" "$residual" "$ME" "$CREDITOR" "$asset" "$token" "$amount" "$exp")
  # Never blind-sign (X-02): compute the digest here and require the adapter to agree before the signer key signs it.
  digest="$(cleara_digest 11155111 "$adapter" "${fields[@]}")"
  remote="$(call "$adapter" 'authorizationDigest(bytes32,bytes32,bytes32,address,address,bytes32,address,uint256,uint64)(bytes32)' "${fields[@]}" --rpc-url "$RPC_SEPOLIA")"
  same_digest "$digest" "$remote" || { echo "DIGEST MISMATCH: computed $digest locally, the RPC's adapter returned ${remote:-nothing}. Refusing to sign." >&2; exit 1; }
  log "EIP-712 digest $digest (computed locally, matches the adapter)"
  sig="$(cast wallet sign --no-hash "${sauth[@]}" "$digest")"
  log "obligationId (the commitment KEY): $obligation"
  h1="$(send "$RPC_SEPOLIA" "$adapter" 'authorizeSettlement(bytes32,bytes32,bytes32,address,address,bytes32,address,uint256,uint64,bytes)' "${fields[@]}" "$sig")"
  log "authorizeSettlement   $h1"; record "Cleara authorizeSettlement [$label]" "sepolia" "$h1"
  h2="$(send "$RPC_SEPOLIA" "$token" 'mint(address,uint256)' "$ME" "$amount")"; log "mint                  $h2"
  h3="$(send "$RPC_SEPOLIA" "$token" 'approve(address,uint256)' "$adapter" "$amount")"; log "approve               $h3"
  echo "OBLIGATION_KEY=$obligation"
  echo "ORIGIN_CONTRACT=$adapter"
  echo "ORIGIN_CHAIN_ID=11155111"
  if [ "${DRY_STOP_BEFORE_EVENT:-0}" = "1" ]; then log "stopping before executeSettlement (DRY_STOP_BEFORE_EVENT=1)"; exit 0; fi
  h4="$(send "$RPC_SEPOLIA" "$adapter" 'executeSettlement(bytes32)' "$obligation")"
  log "executeSettlement     $h4   <- the REAL SettlementExecuted event is in this tx"
  put "CLEARA_${label}_TX" "$h4"; record "Cleara executeSettlement [$label]" "sepolia" "$h4"
  echo "ORIGIN_TX=$h4"
  ;;

talos-unwind)
  label="${1:?label required}"; mode="${2:-recovered}"
  need_label "$label"
  vault="$(need TALOS_VAULT)"; usdc="$(need TALOS_TOKEN)"
  wl_is_addr "$vault" && wl_is_addr "$usdc" || { echo "recorded TALOS_VAULT/TALOS_TOKEN are not addresses" >&2; exit 1; }
  case "$mode" in
    recovered)  collateral=300000000; forward=180000000; fee=6000000 ;;   # Talos' own documented 300 / 180 / 6 figures
    rolledback) collateral=50000000;  forward=0;         fee=0 ;;
    *) echo "mode must be recovered or rolledback" >&2; exit 2 ;;
  esac
  wl_show_rpcs
  wl_expect_chain "$RPC_BASE_SEPOLIA" 84532 RPC_BASE_SEPOLIA || exit 1
  need_code "$RPC_BASE_SEPOLIA" "$vault" "Talos vault"; need_code "$RPC_BASE_SEPOLIA" "$usdc" "Talos token"
  setup_deployer
  saga="$(cast keccak "wrackline-talos-$label")"
  remaining=$(( collateral - forward - fee ))
  log "sagaId (the commitment KEY): $saga   mode: $mode   unwinds: $remaining"
  h="$(send "$RPC_BASE_SEPOLIA" "$usdc" 'mint(address,uint256)' "$ME" "$collateral")"; log "mint                  $h"
  h="$(send "$RPC_BASE_SEPOLIA" "$usdc" 'approve(address,uint256)' "$vault" "$collateral")"; log "approve               $h"
  h="$(send "$RPC_BASE_SEPOLIA" "$vault" 'initiateSagaWithCovenant(bytes32,bytes32,address,uint256,uint256,address,address,address)' "$saga" "$(cast keccak "covenant-$label")" "$usdc" "$collateral" 3600 "$ME" 0x0000000000000000000000000000000000000F0A 0x0000000000000000000000000000000000000FEE)"; log "initiateSaga          $h"
  record "Talos initiateSaga [$label]" "base-sepolia" "$h"
  echo "SAGA_KEY=$saga"; echo "ORIGIN_CONTRACT=$vault"; echo "ORIGIN_CHAIN_ID=84532"
  if [ "${DRY_STOP_BEFORE_EVENT:-0}" = "1" ]; then log "stopping before the rollback (DRY_STOP_BEFORE_EVENT=1)"; exit 0; fi
  h="$(send "$RPC_BASE_SEPOLIA" "$vault" 'dispatchSaga(bytes32)' "$saga")"; log "dispatchSaga          $h"
  if [ "$forward$fee" != "00" ]; then
    h="$(send "$RPC_BASE_SEPOLIA" "$vault" 'executeForwardEffect(bytes32,uint256,uint256,bytes32)' "$saga" "$forward" "$fee" "$(cast keccak "evidence-$label")")"; log "executeForwardEffect  $h"
  fi
  h="$(send "$RPC_BASE_SEPOLIA" "$vault" 'triggerRollbackByCommittedRoute(bytes32,uint256,string)' "$saga" "$remaining" "dependent leg failure")"
  log "triggerRollback       $h   <- the REAL $( [ "$mode" = recovered ] && echo SagaRecovered || echo SagaRolledBack ) event is in this tx"
  put "TALOS_${label}_TX" "$h"; record "Talos rollback [$label, $mode]" "base-sepolia" "$h"
  echo "ORIGIN_TX=$h"
  ;;

status)
  # Read-only: no keystore is unlocked and no password file is needed.
  echo "recorded in $DEPLOY_FILE:"; [ -f "$DEPLOY_FILE" ] && sed 's/^/  /' "$DEPLOY_FILE"
  for pair in "CLEARA_ADAPTER|$RPC_SEPOLIA" "CLEARA_TOKEN|$RPC_SEPOLIA" "TALOS_VAULT|$RPC_BASE_SEPOLIA" "TALOS_TOKEN|$RPC_BASE_SEPOLIA"; do
    k="${pair%%|*}"; r="${pair#*|}"; a="$(get "$k")"; [ -n "$a" ] || continue
    if c="$(cast code "$a" --rpc-url "$r" 2>/dev/null)" && [ "${#c}" -ge 2 ]; then echo "  $k $a code bytes: $(( (${#c} - 2) / 2 ))"
    else echo "  $k $a code bytes: unknown (RPC did not answer)"; fi
  done
  ;;

*) awk 'NR > 1 && !/^#/ { exit } NR > 1' "$0"; exit 2 ;;
esac
