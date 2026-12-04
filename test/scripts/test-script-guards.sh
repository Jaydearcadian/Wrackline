#!/usr/bin/env bash
# Offline tests for the script guards from the web/scripts audit (X-02 to X-11). Run: test/scripts/test-script-guards.sh
#
# No network and no signing: `cast` and `forge` are replaced by test/scripts/fakes/{cast,forge}, which keep chain state
# in a temp directory. Offline helpers (keccak, abi-encode, to-wei) go to the real cast, so it must be on PATH.
#
#   1. script/lib/common.sh    RPC aliases, URL redaction, big-int compare, timeouts, password-file checks, portability
#   2. origins/verify-vendor.sh  vacuous manifest, unlisted, changed and missing files (X-10)
#   3. script/deploy.sh        no destructive start, atomic record, resume, read-backs, timeouts, params (X-04 to X-08)
#   4. origins/origins.sh      chain checks, never blind-signing, keystores only for signing commands (X-02, X-07, X-08)
#   5. script/evidence.sh      origin label from chain state, hop binding, chain ids (X-03)
#   6. script/preflight.sh     address validation, RPC alias conflicts (X-06, X-11)
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
FAKES="$ROOT/test/scripts/fakes"
REAL_CAST="$(type -P cast || true)"
[ -n "$REAL_CAST" ] || { echo "skip: script guards (real cast not on PATH; it is used for keccak/abi-encode only)"; exit 0; }
export REAL_CAST FAKE_REPO="$ROOT"
# shellcheck source=../../script/lib/common.sh
source "$ROOT/script/lib/common.sh"

pass=0; fail=0
ok()  { pass=$((pass + 1)); }
bad() { fail=$((fail + 1)); printf 'FAIL: %s\n' "$*" >&2; }
check() { local what="$1"; shift; if "$@"; then ok; else bad "$what"; fi; }
has() { grep -q -- "$2" "$1"; }          # has <file> <regex>
hasnt() { ! grep -q -- "$2" "$1"; }

TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
SECRETS="$(mktemp -d)"; trap 'rm -rf "$TMP" "$SECRETS"' EXIT     # outside the repository
PW="$SECRETS/pw"; printf 'not-a-real-password\n' > "$PW"; chmod 600 "$PW"
SPW="$SECRETS/spw"; printf 'not-a-real-password-2\n' > "$SPW"; chmod 600 "$SPW"
export RPC_SEPOLIA=https://sepolia.fake.test RPC_BASE_SEPOLIA=https://base.fake.test RPC_LASNA=https://lasna.fake.test
unset SEPOLIA_RPC BASE_SEPOLIA_RPC LASNA_RPC WRACKLINE_RPC_SEPOLIA WRACKLINE_RPC_BASE_SEPOLIA WRACKLINE_RPC_LASNA

# fresh_state: a new fake chain. Sets FAKE_STATE.
fresh_state() { FAKE_STATE="$(mktemp -d "$TMP/state.XXXX")"; export FAKE_STATE; : > "$FAKE_STATE/calls"; }
# run_fake <out> <err> <cmd...>: run with the fakes first on PATH; status in $RC.
run_fake() { local o="$1" e="$2"; shift 2; PATH="$FAKES:$PATH" "$@" > "$o" 2> "$e"; RC=$?; }

# --- 1. common.sh ---------------------------------------------------------------------------------------------------
(
  unset RPC_SEPOLIA RPC_BASE_SEPOLIA RPC_LASNA
  wl_resolve_rpcs && [ "$RPC_SEPOLIA" = "$WL_DEFAULT_RPC_SEPOLIA" ] && [ "$SEPOLIA_RPC" = "$RPC_SEPOLIA" ]
) && ok || bad "defaults when nothing is set"
( unset RPC_SEPOLIA; SEPOLIA_RPC=https://legacy.example; wl_resolve_rpcs && [ "$RPC_SEPOLIA" = https://legacy.example ] ) && ok || bad "legacy SEPOLIA_RPC is an alias (X-06)"
( unset RPC_LASNA; WRACKLINE_RPC_LASNA=https://sdk.example; wl_resolve_rpcs && [ "$LASNA_RPC" = https://sdk.example ] ) && ok || bad "SDK WRACKLINE_RPC_* is an alias"
( RPC_BASE_SEPOLIA=https://same.example BASE_SEPOLIA_RPC=https://same.example; wl_resolve_rpcs ) && ok || bad "two names with the same URL are fine"
( RPC_BASE_SEPOLIA=https://a.example BASE_SEPOLIA_RPC=https://b.example; wl_resolve_rpcs 2>/dev/null ); [ $? = 2 ] && ok || bad "conflicting names are refused with 2"

[ "$(wl_redact_url https://eth-sepolia.g.alchemy.com/v2/SECRETKEY)" = "https://eth-sepolia.g.alchemy.com/…" ] && ok || bad "a keyed path is redacted"
[ "$(wl_redact_url 'https://rpc.example/?key=SECRET')" = "https://rpc.example/…" ] && ok || bad "a query is redacted"
[ "$(wl_redact_url https://lasna-rpc.rnk.dev/)" = "https://lasna-rpc.rnk.dev" ] && ok || bad "a bare trailing slash is not reported as a path"
[ "$(wl_redact_url https://user:pw@rpc.example)" = "https://rpc.example" ] && ok || bad "userinfo is dropped"
case "$(wl_redact_url 'https://u:SECRET@h.example/x')" in *SECRET*) bad "secret leaked by redaction" ;; *) ok ;; esac

wl_uint_ge 1000000000000000000000000000000 999999999999999999999999999999 && ok || bad "big uint compare (no 64-bit overflow)"
! wl_uint_ge 500000000000000000 2000000000000000000 && ok || bad "smaller is not >="
wl_uint_ge 0005 5 && ok || bad "leading zeros"
wl_uint_ge x 1; [ $? = 2 ] && ok || bad "non-numbers are an error"

for mode in "" perl; do
  if [ "$mode" = perl ] && ! command -v perl >/dev/null; then continue; fi
  ( WL_TIMEOUT_MODE=""; WL_FORCE_TIMEOUT_MODE="$mode"; wl_timeout 1 sleep 5; rc=$?; wl_timed_out "$rc" ) && ok || bad "timeout fires (${mode:-default} mode)"
  ( WL_TIMEOUT_MODE=""; WL_FORCE_TIMEOUT_MODE="$mode"; [ "$(wl_timeout 5 echo hi)" = hi ] ) && ok || bad "timeout passes output and status (${mode:-default} mode)"
done
( WL_TIMEOUT_MODE=""; WL_FORCE_TIMEOUT_MODE=none; [ "$(wl_timeout 1 echo ran)" = ran ] ) && ok || bad "no-timeout fallback still runs the command"

printf 'abc' > "$TMP/f"
[ "$(wl_sha256 "$TMP/f")" = ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad ] && ok || bad "sha256 helper"

wl_check_secret_file PW "$PW" "$ROOT" && ok || bad "a 600 password file outside the repo is accepted"
chmod 400 "$PW"; wl_check_secret_file PW "$PW" "$ROOT" && ok || bad "400 is accepted"; chmod 600 "$PW"
cp "$PW" "$SECRETS/loose"; chmod 644 "$SECRETS/loose"
wl_check_secret_file PW "$SECRETS/loose" "$ROOT" 2>"$TMP/e"; [ $? = 2 ] && has "$TMP/e" "chmod 600" && ok || bad "644 is refused (X-07)"
hasnt "$TMP/e" "not-a-real-password" && ok || bad "the refusal never prints the contents"
INREPO="$ROOT/test/scripts/.pw-test-$$"; cp "$PW" "$INREPO"; chmod 600 "$INREPO"
wl_check_secret_file PW "$INREPO" "$ROOT" 2>"$TMP/e"; [ $? = 2 ] && has "$TMP/e" "inside the repository" && ok || bad "a password file in the repo is refused"
rm -f "$INREPO"
wl_check_secret_file PW "$SECRETS/missing" "$ROOT" 2>/dev/null; [ $? = 2 ] && ok || bad "a missing password file is refused"

[ "$(wl_table_cell $'a|b\nc')" = "a/b c" ] && ok || bad "table cells cannot break the txlog table (X-11)"
wl_is_label run-1.a_b && ok || bad "label ok"
! wl_is_label 'a|b' && ! wl_is_label '' && ! wl_is_label "$(printf 'x%.0s' {1..65})" && ! wl_is_label $'a\nb' && ok || bad "bad labels refused"
[ "$(wl_json_field "$(printf '{\n  "deployedTo": "0xabc",\n  "transactionHash": "0xdef"\n}')" deployedTo)" = 0xabc ] && ok || bad "json field from pretty-printed forge output"

# Portability lint (X-09): no bash-4-only syntax and no unguarded GNU tools in the scripts in scope.
SCRIPTS=("$ROOT/script/deploy.sh" "$ROOT/script/evidence.sh" "$ROOT/script/preflight.sh" "$ROOT/origins/origins.sh" "$ROOT/origins/verify-vendor.sh" "$ROOT/script/lib/common.sh")
for f in "${SCRIPTS[@]}"; do
  n="${f#"$ROOT"/}"
  ! grep -vE '^[[:space:]]*#' "$f" | grep -nE '\$\{[A-Za-z_]+(,,|\^\^)\}|declare -A|mapfile|readarray|local -n|\$\{[A-Za-z_]+@[LUQ]\}' >/dev/null && ok || bad "$n uses bash-4-only syntax"
  ! grep -nE '(^|[;&|(]|\s)(timeout|sha256sum|gtimeout) ' "$f" | grep -v 'common.sh' | grep -vE '^\s*#|:\s*#' | grep -vE 'wl_timeout|command -v' >/dev/null || [ "$n" = script/lib/common.sh ] && ok || bad "$n calls timeout/sha256sum directly"
  bash -n "$f" && ok || bad "$n has a syntax error"
done

# --- 2. verify-vendor.sh (X-10) ---------------------------------------------------------------------------------------
vend() { # vend <dir> <expected rows>: run verify-vendor against a fixture dir
  VENDOR_DIR="$1" EXPECTED_ROWS="$2" bash "$ROOT/origins/verify-vendor.sh" > "$TMP/vo" 2> "$TMP/ve"; RC=$?
}
V="$TMP/vendor"; mkdir -p "$V/x"; printf 'contract A {}\n' > "$V/x/A.sol"
sha="$(wl_sha256 "$V/x/A.sol")"
printf '| File | Src | Commit | SHA-256 |\n|---|---|---|---|\n| `x/A.sol` | s | c | `%s` |\n' "$sha" > "$V/MANIFEST.md"
vend "$V" 1; [ "$RC" = 0 ] && ok || bad "vendor: one listed, matching file passes ($(cat "$TMP/ve"))"
vend "$V" 4; [ "$RC" = 1 ] && has "$TMP/ve" "expected 4" && ok || bad "vendor: fewer rows than expected fails"
printf '| File | Src | Commit | SHA-256 |\n|---|---|---|---|\n| `x/A.sol` | s | c | not-a-sha |\n' > "$V/MANIFEST.md"
vend "$V" 1; [ "$RC" = 1 ] && has "$TMP/ve" "0 verifiable row" && ok || bad "vendor: a manifest with zero valid rows fails (was vacuous)"
printf '| File | Src | Commit | SHA-256 |\n|---|---|---|---|\n| `x/A.sol` | s | c | `%s` |\n' "$sha" > "$V/MANIFEST.md"
printf 'contract Evil {}\n' > "$V/x/Evil.sol"
vend "$V" 1; [ "$RC" = 1 ] && has "$TMP/ve" "UNLISTED x/Evil.sol" && ok || bad "vendor: an unlisted file fails"
rm "$V/x/Evil.sol"; printf 'contract A { uint x; }\n' > "$V/x/A.sol"
vend "$V" 1; [ "$RC" = 1 ] && has "$TMP/ve" "CHANGED" && ok || bad "vendor: a changed file fails"
rm "$V/x/A.sol"
vend "$V" 1; [ "$RC" = 1 ] && has "$TMP/ve" "MISSING" && ok || bad "vendor: a missing file fails"
bash "$ROOT/origins/verify-vendor.sh" > "$TMP/vo" 2>&1 && has "$TMP/vo" "4 of 4 files verified" && ok || bad "vendor: the real origins/vendor verifies 4 of 4"

# --- 3. deploy.sh (X-04 to X-08, X-11) ---------------------------------------------------------------------------------
OUTD="$TMP/deploy-out"
deploy_run() { # deploy_run <stack> [VAR=value...]: deploy.sh against the fake chain; out/err in $TMP/do, $TMP/de
  local stack="$1"; shift
  run_fake "$TMP/do" "$TMP/de" env ACCOUNT=test PASSWORD_FILE="$PW" OUT_DIR="$OUTD" SEND_TIMEOUT=5 RECEIPT_TIMEOUT=5 FORGE_TIMEOUT=5 CAST_TIMEOUT=5 "$@" bash "$ROOT/script/deploy.sh" "$stack"
}
creates() { grep -c '^forge create' "$FAKE_STATE/calls"; }
rec() { grep -E "^$2=" "$1" | tail -1 | cut -d= -f2-; }

rm -rf "$OUTD"; fresh_state
deploy_run breaker
[ "$RC" = 0 ] && ok || bad "deploy breaker on the fake chain (exit $RC): $(tail -3 "$TMP/de")"
[ -f "$OUTD/breaker.env" ] && [ ! -e "$OUTD/breaker.env.partial" ] && ok || bad "a complete run leaves only the final record"
for k in STACK DEPLOYER PARAMS CONTROLLER WATCH RECEIVER VAULT SCOPE DESTINATIONS_TX COMPLETE; do [ -n "$(rec "$OUTD/breaker.env" "$k")" ] && ok || bad "record has $k"; done
[ "$(creates)" = 4 ] && ok || bad "4 contracts deployed (got $(creates))"
[ "$(grep -c 'setDestinations' "$FAKE_STATE/calls" | tr -d ' ')" -ge 1 ] && grep -q -- 'send --async' "$FAKE_STATE/calls" && ok || bad "setDestinations sent with --async (X-08)"
has "$TMP/de" "sent 0x" && ok || bad "the tx hash is printed before the receipt wait"
has "$TMP/de" "RPC_SEPOLIA=https://sepolia.fake.test" && ok || bad "the RPCs in use are printed"
for g in 'UNFREEZE_DELAY()' 'BREAKER_SCOPE()' 'TOKEN()' 'destinationAt(uint256)' 'destinationCount()' 'ORIGIN_CHAIN_ID()' 'CALLBACK_GAS_LIMIT()' 'OWNER()' 'debt(address)' 'cast balance'; do
  grep -qF -- "$g" "$FAKE_STATE/calls" && ok || bad "read-back covers $g (X-05)"
done
[ "$(stat -c %a "$OUTD/breaker.env" 2>/dev/null || stat -f %Lp "$OUTD/breaker.env")" = 600 ] && ok || bad "record written with umask 077 (X-07)"
hasnt "$TMP/de" "not-a-real-password" && hasnt "$TMP/do" "not-a-real-password" && ok || bad "no password in the output"

before="$(cat "$OUTD/breaker.env")"; : > "$FAKE_STATE/calls"
deploy_run breaker
[ "$RC" = 2 ] && has "$TMP/de" "FORCE=1" && ok || bad "an existing record is refused without FORCE (X-04)"
[ "$(cat "$OUTD/breaker.env")" = "$before" ] && [ "$(creates)" = 0 ] && ok || bad "the refused run truncated nothing and deployed nothing"
deploy_run breaker RESUME=1
[ "$RC" = 2 ] && has "$TMP/de" "no .*partial to resume" && ok || bad "RESUME=1 without a partial record is refused"
deploy_run breaker FORCE=1
[ "$RC" = 0 ] && [ "$(rec "$OUTD/breaker.env" CONTROLLER)" != "$(printf '%s\n' "$before" | grep '^CONTROLLER=' | cut -d= -f2)" ] && ok || bad "FORCE=1 replaces the record with the new run"

rm -rf "$OUTD"; fresh_state
deploy_run breaker FAKE_CALL_UNFREEZE_DELAY=1
[ "$RC" = 1 ] && has "$TMP/de" "READBACK MISMATCH for receiver unfreeze delay" && ok || bad "a wrong unfreeze delay stops the run (X-05)"
P="$OUTD/breaker.env.partial"
[ ! -e "$OUTD/breaker.env" ] && [ -f "$P" ] && ok || bad "a failed run leaves only the .partial record"
has "$TMP/de" "INCOMPLETE" && has "$TMP/de" "RECEIVER=0x" && has "$TMP/de" "RESUME=1" && ok || bad "a failed run lists what it deployed and how to resume"
c1="$(rec "$P" CONTROLLER)"; w1="$(rec "$P" WATCH)"; r1="$(rec "$P" RECEIVER)"
deploy_run breaker
[ "$RC" = 2 ] && has "$TMP/de" "RESUME=1 continues it" && ok || bad "a partial record is refused without RESUME"
: > "$FAKE_STATE/calls"
deploy_run breaker RESUME=1
[ "$RC" = 0 ] && ok || bad "resume completes (exit $RC): $(tail -3 "$TMP/de")"
[ "$(creates)" = 1 ] && grep -q 'FreezableVault' "$FAKE_STATE/calls" && ok || bad "resume deploys only what is missing (got $(creates) creates)"
[ "$(rec "$OUTD/breaker.env" CONTROLLER)" = "$c1" ] && [ "$(rec "$OUTD/breaker.env" WATCH)" = "$w1" ] && [ "$(rec "$OUTD/breaker.env" RECEIVER)" = "$r1" ] && ok || bad "resume reuses the recorded addresses"
grep -qF "UNFREEZE_DELAY()" "$FAKE_STATE/calls" && grep -qF "owner()" "$FAKE_STATE/calls" && ok || bad "reused components are read back again"

rm -rf "$OUTD"; fresh_state
deploy_run breaker FAKE_FORGE_FAIL=BreakerReceiver
[ "$RC" = 1 ] && [ -n "$(rec "$OUTD/breaker.env.partial" WATCH)" ] && [ -z "$(rec "$OUTD/breaker.env.partial" RECEIVER)" ] && ok || bad "a failed deploy keeps what came before it"
deploy_run breaker RESUME=1 UNFREEZE_DELAY=7200
[ "$RC" = 2 ] && has "$TMP/de" "parameters changed" && ok || bad "a resume with different parameters is refused"
deploy_run breaker RESUME=1 ACCOUNT=test-signer
[ "$RC" = 2 ] && has "$TMP/de" "was deployed by" && ok || bad "a resume by another deployer is refused"

rm -rf "$OUTD"; fresh_state
deploy_run breaker FAKE_RECEIPT_HANG=1 RECEIPT_TIMEOUT=1
[ "$RC" = 3 ] && has "$TMP/de" "sent 0x" && has "$TMP/de" "no receipt yet" && ok || bad "a receipt timeout exits 3 with the hash (X-08) (exit $RC)"
rm -rf "$OUTD"; fresh_state
deploy_run breaker FAKE_FORGE_HANG=GuardianController FORGE_TIMEOUT=1
[ "$RC" = 3 ] && has "$TMP/de" "may have been broadcast" && ok || bad "a forge timeout exits 3 (exit $RC)"

rm -rf "$OUTD"; fresh_state
deploy_run breaker FAKE_CHAIN_BASE=8453
[ "$RC" = 1 ] && has "$TMP/de" "RPC_BASE_SEPOLIA: expected chain id 84532, got 8453" && [ "$(creates)" = 0 ] && [ ! -e "$OUTD/breaker.env.partial" ] && ok || bad "a wrong chain is refused before anything is written or deployed"
deploy_run breaker PASSWORD_FILE="$SECRETS/loose"
[ "$RC" = 2 ] && has "$TMP/de" "mode 644" && ok || bad "deploy refuses a loose password file (X-07)"
deploy_run breaker SCOPE_LABEL='x|y'
[ "$RC" = 2 ] && [ ! -e "$OUTD/breaker.env.partial" ] && ok || bad "a bad SCOPE_LABEL is refused before anything is written (X-11)"
deploy_run breaker GUARDIAN=0x1234
[ "$RC" = 2 ] && has "$TMP/de" "GUARDIAN must be an address" && ok || bad "a bad GUARDIAN is refused"
deploy_run breaker WATCH_FUNDING='1e18'
[ "$RC" = 2 ] && ok || bad "a bad funding amount is refused"
deploy_run breaker SEPOLIA_RPC=https://other.fake.test
[ "$RC" = 2 ] && has "$TMP/de" "both set, to different URLs" && ok || bad "deploy refuses conflicting RPC names (X-06)"
deploy_run breaker FAKE_DEBT=5
[ "$RC" = 1 ] && has "$TMP/de" "owes 5 wei" && ok || bad "a watch in debt fails the funding read-back"

rm -rf "$OUTD"; fresh_state
deploy_run detection PER_EVENT_CAP=777 CUMULATIVE_CAP=5 WINDOW_SECONDS=60
[ "$RC" = 0 ] && ok || bad "deploy detection (exit $RC): $(tail -3 "$TMP/de")"
grep -qF "rule()" "$FAKE_STATE/calls" && grep -qF "METRIC_TOPIC0()" "$FAKE_STATE/calls" && ok || bad "detector rule and topic are read back"
rm -rf "$OUTD"; fresh_state
deploy_run detection FAKE_CALL_rule=$'1\n0\n0'
[ "$RC" = 1 ] && has "$TMP/de" "detector rule" && ok || bad "a wrong detector rule stops the run"

rm -rf "$OUTD"; fresh_state
deploy_run clearing
[ "$RC" = 0 ] && ok || bad "deploy clearing (exit $RC): $(tail -3 "$TMP/de")"
for k in LEDGER ENGINE VAULT PREDICTED_VAULT; do [ -n "$(rec "$OUTD/clearing.env" "$k")" ] && ok || bad "clearing record has $k"; done
[ "$(rec "$OUTD/clearing.env" VAULT)" = "$(rec "$OUTD/clearing.env" PREDICTED_VAULT)" ] && ok || bad "vault landed at the predicted address"
for g in 'MAX_PARTICIPANTS()' 'DESTINATION_CHAIN_ID()' 'MAX_OBLIGATIONS_PER_EPOCH()' '_SERVICE_PROVIDER()'; do grep -qF -- "$g" "$FAKE_STATE/calls" && ok || bad "clearing read-back covers $g"; done
rm -rf "$OUTD"; fresh_state
deploy_run clearing FAKE_FORGE_FAIL=SettlementVault
[ "$RC" = 1 ] && [ -n "$(rec "$OUTD/clearing.env.partial" ENGINE)" ] && ok || bad "clearing: a failed vault deploy keeps the engine recorded"
echo 99 > "$FAKE_STATE/base_count"      # a Base transaction slipped in: the deployer's next address moved
deploy_run clearing RESUME=1
[ "$RC" = 1 ] && has "$TMP/de" "vault address prediction" && ok || bad "clearing resume refuses when the vault can no longer land at the engine's address"

# Clearing after the audit fixes: new constructor arguments, bindVault after the vault, and its read-backs.
rm -rf "$OUTD"; fresh_state
deploy_run clearing MIN_AMOUNT=5 SETTLEMENT_TIMEOUT=7200
[ "$RC" = 0 ] && ok || bad "deploy clearing with MIN_AMOUNT and SETTLEMENT_TIMEOUT (exit $RC): $(tail -3 "$TMP/de")"
L="$(rec "$OUTD/clearing.env" LEDGER)"; V="$(rec "$OUTD/clearing.env" VAULT)"; E="$(rec "$OUTD/clearing.env" ENGINE)"
[ -n "$(rec "$OUTD/clearing.env" BIND_VAULT_TX)" ] && ok || bad "clearing record has BIND_VAULT_TX"
grep -qx "arg3=16" "$FAKE_STATE/c_$L" && grep -qx "arg4=8" "$FAKE_STATE/c_$L" && grep -qx "arg5=5" "$FAKE_STATE/c_$L" && ok || bad "ledger deployed with (token, clearer, MAX_OBLIGATIONS, MAX_PARTICIPANTS, MIN_AMOUNT)"
grep -qx "arg4=$L" "$FAKE_STATE/c_$V" && grep -qx "arg5=7200" "$FAKE_STATE/c_$V" && ok || bad "vault deployed with (proxy, engine, token, LEDGER, SETTLEMENT_TIMEOUT)"
grep -qx "arg6=8" "$FAKE_STATE/c_$E" && ok || bad "engine deployed with MAX_PARTICIPANTS equal to the ledger's"
[ "$(cat "$FAKE_STATE/vault_$L")" = "$V" ] && ok || bad "bindVault bound the ledger to the vault"
vline="$(grep -n 'SettlementVault' "$FAKE_STATE/calls" | grep '^[0-9]*:forge create' | head -1 | cut -d: -f1)"
bline="$(grep -n "send --async .* $L bindVault(address) $V" "$FAKE_STATE/calls" | head -1 | cut -d: -f1)"
[ -n "$vline" ] && [ -n "$bline" ] && [ "$bline" -gt "$vline" ] && ok || bad "bindVault is sent after the vault deploy (it would consume the predicted nonce otherwise) (vault line $vline, bind line $bline)"
for g in 'DEPLOYER()' 'MAX_PARTICIPANTS()' 'MIN_AMOUNT()' 'LEDGER()' 'SETTLEMENT_TIMEOUT()' 'vault()'; do grep -qF -- "$g" "$FAKE_STATE/calls" && ok || bad "clearing read-back covers $g"; done
[ "$(grep -c "call --rpc-url https://base.fake.test $V TOKEN()" "$FAKE_STATE/calls")" -ge 2 ] && grep -qF "$L TOKEN()" "$FAKE_STATE/calls" && ok || bad "vault.TOKEN() is compared with ledger.TOKEN()"
has "$TMP/de" "deposit into the vault BEFORE registering" && ok || bad "clearing tells the operator to deposit before registering"

# A failed bindVault leaves a partial record; RESUME binds without redeploying anything.
rm -rf "$OUTD"; fresh_state
deploy_run clearing FAKE_RECEIPT_STATUS=0
[ "$RC" = 1 ] && [ -n "$(rec "$OUTD/clearing.env.partial" VAULT)" ] && [ ! -e "$OUTD/clearing.env" ] && ok || bad "a failed bindVault stops the run with the vault recorded (exit $RC)"
: > "$FAKE_STATE/calls"
deploy_run clearing RESUME=1
[ "$RC" = 0 ] && [ "$(creates)" = 0 ] && grep -q 'bindVault' "$FAKE_STATE/calls" && ok || bad "resume after a failed bind deploys nothing and binds (exit $RC, $(creates) creates)"
: > "$FAKE_STATE/calls"; mv "$OUTD/clearing.env" "$OUTD/clearing.env.partial"
deploy_run clearing RESUME=1
[ "$RC" = 0 ] && ! grep -q 'send.*bindVault' "$FAKE_STATE/calls" && has "$TMP/de" "already bound" && ok || bad "a resume of a bound ledger does not bind again"
# A ledger already bound to another vault is a mismatch (bindVault is one-shot).
rm -rf "$OUTD"; fresh_state
echo 0x00000000000000000000000000000000000dead0 > "$FAKE_STATE/vault_0x00000000000000000000000000000000ba5e0000"
deploy_run clearing
[ "$RC" = 1 ] && has "$TMP/de" "the ledger is bound to 0x00000000000000000000000000000000000dead0" && ok || bad "a ledger bound to another vault stops the run (exit $RC)"

# Parameter bounds (the constructors' own), refused before anything is written or deployed.
for bad_param in MAX_PARTICIPANTS=9 MAX_PARTICIPANTS=1 MAX_OBLIGATIONS=33 MAX_OBLIGATIONS=0 MIN_AMOUNT=0 MIN_AMOUNT=340282366920938463463374607431768211456 SETTLEMENT_TIMEOUT=599 SETTLEMENT_TIMEOUT=2592001 CALLBACK_GAS=599999; do
  rm -rf "$OUTD"; fresh_state
  deploy_run clearing "$bad_param"
  [ "$RC" = 2 ] && [ "$(creates)" = 0 ] && [ ! -e "$OUTD/clearing.env.partial" ] && ok || bad "clearing refuses $bad_param before anything is written (exit $RC)"
done
for bad_param in UNFREEZE_DELAY=599 UNFREEZE_DELAY=2592001; do
  rm -rf "$OUTD"; fresh_state
  deploy_run breaker "$bad_param"
  [ "$RC" = 2 ] && has "$TMP/de" "UNFREEZE_DELAY must be between 600 and 2592000" && [ "$(creates)" = 0 ] && ok || bad "breaker refuses $bad_param (exit $RC)"
done
rm -rf "$OUTD"; fresh_state
deploy_run detection CUMULATIVE_CAP=5 WINDOW_SECONDS=31536001
[ "$RC" = 2 ] && [ "$(creates)" = 0 ] && ok || bad "detection refuses a cumulative window above 365 days"
rm -rf "$OUTD"; fresh_state
deploy_run breaker UNFREEZE_DELAY=600
[ "$RC" = 0 ] && grep -qF 'pendingOwner()' "$FAKE_STATE/calls" && grep -qF 'pendingGuardian()' "$FAKE_STATE/calls" && grep -qF 'active()' "$FAKE_STATE/calls" && ok || bad "breaker reads back pendingOwner, pendingGuardian and active (exit $RC)"
# Detection: the demo MetricEmitter is owner-only; its owner must be the deployer that will drive it.
rm -rf "$OUTD"; fresh_state
deploy_run detection
[ "$RC" = 0 ] && grep -qE '0x000000000000000000000000000000005e90[0-9a-f]{4} OWNER\(\)' "$FAKE_STATE/calls" && ok || bad "detection reads back the metric emitter's OWNER (exit $RC)"
rm -rf "$OUTD"; fresh_state
deploy_run detection FAKE_CALL_OWNER=0x000000000000000000000000000000000000dEaD
[ "$RC" = 1 ] && has "$TMP/de" "READBACK MISMATCH for metric emitter owner" && ok || bad "a metric emitter owned by someone else stops the run (exit $RC)"
rm -rf "$OUTD"; fresh_state
printf 'name=Metric\n' > "$FAKE_STATE/c_0x00000000000000000000000000000000000ab0c1"
deploy_run detection METRIC_EMITTER=0x00000000000000000000000000000000000ab0c1
[ "$RC" = 0 ] && has "$TMP/de" "not read back for an owner" && ! grep -qF '0x00000000000000000000000000000000000ab0c1 OWNER()' "$FAKE_STATE/calls" && ok || bad "a given METRIC_EMITTER is not read for OWNER, and the log says so (exit $RC)"

# deploy-guard's sourcing contract still holds: sourcing defines functions and runs nothing.
( source "$ROOT/script/deploy.sh"; declare -f local_rpc_url_ok wei_of strip_cast wl_resolve_rpcs >/dev/null ) && ok || bad "deploy.sh still sources cleanly"
[ "$( (source "$ROOT/script/deploy.sh"; wei_of 0.5ether) )" = 500000000000000000 ] && ok || bad "wei_of 0.5ether"
[ "$( (source "$ROOT/script/deploy.sh"; strip_cast '  (84532 [8.453e4], 0xAb)  ') )" = "(84532, 0xAb)" ] && ok || bad "strip_cast"

# --- 4. origins.sh (X-02, X-07, X-08, X-11) ----------------------------------------------------------------------------
ADAPTER=0x00000000000000000000000000000000000ada01
TOKEN=0x00000000000000000000000000000000000070c1
DEPF="$TMP/origins-live.env"
origins_state() { # a fake Sepolia with the Cleara adapter and token recorded
  fresh_state
  printf 'name=SettlementAdapterV2\narg1=0x1d771Ec828755949f4D3701647667F1F17051239\narg2=%s\narg3=%s\n' "${1:-0x2E882fD939866A5Af5e4812758778f2f28162340}" "$TOKEN" > "$FAKE_STATE/c_$ADAPTER"
  printf 'name=Token\n' > "$FAKE_STATE/c_$TOKEN"
  printf 'CLEARA_ADAPTER=%s\nCLEARA_TOKEN=%s\n' "$ADAPTER" "$TOKEN" > "$DEPF"
}
orun() { run_fake "$TMP/oo" "$TMP/oe" env DEPLOY_FILE="$DEPF" PASSWORD_FILE="$PW" SIGNER_PASSWORD_FILE="$SPW" CREDITOR=0x000000000000000000000000000000000000c0de CAST_TIMEOUT=5 SEND_TIMEOUT=5 RECEIPT_TIMEOUT=5 "$@"; }
no_wallet() { ! grep -qE '^cast wallet' "$FAKE_STATE/calls"; }
no_send() { ! grep -qE '^cast send' "$FAKE_STATE/calls"; }

origins_state
run_fake "$TMP/oo" "$TMP/oe" env -u PASSWORD_FILE -u CREDITOR DEPLOY_FILE="$DEPF" bash "$ROOT/origins/origins.sh"
[ "$RC" = 2 ] && has "$TMP/oo" "cleara-settle" && ok || bad "origins usage needs no password file"
run_fake "$TMP/oo" "$TMP/oe" env -u PASSWORD_FILE -u CREDITOR DEPLOY_FILE="$DEPF" bash "$ROOT/origins/origins.sh" status
[ "$RC" = 0 ] && has "$TMP/oo" "CLEARA_ADAPTER $ADAPTER code bytes: 5" && no_wallet && ok || bad "status is read-only: no keystore, no CREDITOR (X-07) (exit $RC: $(cat "$TMP/oe"))"

origins_state
orun FAKE_CHAIN_SEPOLIA=1 bash "$ROOT/origins/origins.sh" cleara-settle t1
[ "$RC" = 1 ] && has "$TMP/oe" "expected chain id 11155111, got 1" && no_wallet && no_send && ok || bad "cleara-settle refuses a wrong chain before unlocking anything (X-02)"
origins_state
orun FAKE_DIGEST=0x1111111111111111111111111111111111111111111111111111111111111111 bash "$ROOT/origins/origins.sh" cleara-settle t1
[ "$RC" = 1 ] && has "$TMP/oe" "DIGEST MISMATCH" && ! grep -q '^cast wallet sign' "$FAKE_STATE/calls" && no_send && ok || bad "a digest from the RPC that differs from the local one is never signed (X-02)"
origins_state 0x000000000000000000000000000000000000dead
orun bash "$ROOT/origins/origins.sh" cleara-settle t1
[ "$RC" = 1 ] && has "$TMP/oe" "authorizationSigner is not" && ! grep -q '^cast wallet sign' "$FAKE_STATE/calls" && ok || bad "an adapter with another signer is refused"
origins_state
orun DRY_STOP_BEFORE_EVENT=1 bash "$ROOT/origins/origins.sh" cleara-settle t1
[ "$RC" = 0 ] && ok || bad "cleara-settle with a matching digest (exit $RC): $(tail -3 "$TMP/oe")"
dig="$(sed -n 's/^EIP-712 digest \(0x[0-9a-f]*\) .*/\1/p' "$TMP/oe")"
sign="$(grep '^cast wallet sign' "$FAKE_STATE/calls" | head -1)"
[ -n "$dig" ] && case "$sign" in *"--no-hash"*"$dig") true ;; *) false ;; esac && ok || bad "the signer signs exactly the locally computed digest ($dig / $sign)"
case "$sign" in *"--password-file $SPW"*) ok ;; *) bad "the signer keystore uses SIGNER_PASSWORD_FILE" ;; esac
[ "$(grep -c '^cast send --async' "$FAKE_STATE/calls")" = 3 ] && ok || bad "authorize, mint, approve sent with --async (X-08)"
has "$TMP/oe" "sent 0x" && ok || bad "origins prints each hash before waiting"
[ ! -e "$DEPF.tmp" ] && ok || bad "no temp record left behind"
origins_state
orun SIGNER_PASSWORD_FILE= DRY_STOP_BEFORE_EVENT=1 bash "$ROOT/origins/origins.sh" cleara-settle t2
[ "$RC" = 0 ] && has "$TMP/oe" "SIGNER_PASSWORD_FILE not set" && ok || bad "one password for both keystores is warned about"
origins_state
orun bash "$ROOT/origins/origins.sh" cleara-settle 'bad|label'
[ "$RC" = 2 ] && no_wallet && ok || bad "a label that would break the txlog is refused (X-11)"
origins_state
orun PASSWORD_FILE="$SECRETS/loose" bash "$ROOT/origins/origins.sh" cleara-settle t1
[ "$RC" = 2 ] && has "$TMP/oe" "mode 644" && no_wallet && ok || bad "origins refuses a loose password file (X-07)"
origins_state
orun FAKE_RECEIPT_HANG=1 RECEIPT_TIMEOUT=1 bash "$ROOT/origins/origins.sh" cleara-settle t1
[ "$RC" = 3 ] && has "$TMP/oe" "TIMEOUT: 0x" && ok || bad "a receipt timeout exits 3 with the hash (X-08) (exit $RC)"
origins_state
orun FAKE_CHAIN_BASE=8453 bash "$ROOT/origins/origins.sh" deploy-talos
[ "$RC" = 1 ] && no_wallet && ! grep -q '^forge' "$FAKE_STATE/calls" && ok || bad "deploy-talos refuses a wrong chain before unlocking or deploying"

# The local digest is the real EIP-712 digest: checked against an independent computation (viem hashTypedData).
dig="$( source "$ROOT/origins/origins.sh"; cleara_digest 11155111 0x52Ee91dF05783B31d5a12a8636C350499FAb4316 \
  0xd2d0628354ea93e3be965f9c50b184557da70c6a6ef9365cf42f4d7a49c3309e 0x953ae226cc035b2edfb0e2678f21e0b929b6093354a691d704f2c7333ed002bc \
  0xbec98ffe0fa5e45e7374ac6b2505430cb6f516282cb80b7a7d9467456668ef0b 0x1d771Ec828755949f4D3701647667F1F17051239 \
  0x2E882fD939866A5Af5e4812758778f2f28162340 0xc4ae21aac0c6549d71dd96035b7e0bdb6c79ebdba8891b666115bc976d16a29e \
  0x705c29c04322C65a3F3DB742abf85d3288136b94 340000000000000000000000 1800000000 )"
[ "$dig" = 0x32a5787735bd3c18a39780392cb9cadc85c448221843a8e10a6aac22a2f60d5b ] && ok || bad "cleara_digest matches viem's hashTypedData vector (got $dig)"

# --- 5. evidence.sh (X-03) ------------------------------------------------------------------------------------------
if command -v python3 >/dev/null; then
  EMIT=0x52ee91df05783b31d5a12a8636c350499fab4316
  MOCKE=0x00000000000000000000000000000000000000aa
  # The current live release stack (deployments/release.env), lower-cased: the fake chain keys its state by address.
  WATCH=0x5374c4df49a5dff4469e962cd3b28867c5e528a2
  GATE=0x116faace9518ea4e42fa6fed50fc238a1a129b07
  OTX=0x$(printf '1%.0s' {1..64}); RTX=0x$(printf '2%.0s' {1..64}); DTX=0x$(printf '3%.0s' {1..64})
  KEY=0xf59c678c3646e107fecd38c235fb812f0af7a2c649240886a0ead498def47248
  REALF="$TMP/real.env"; printf 'CLEARA_ADAPTER=%s\n' "$EMIT" > "$REALF"
  XTX=0x$(printf '4%.0s' {1..64})
  SPONSOR=0x2e882fd939866a5af5e4812758778f2f28162340
  T_CLEARA="$("$REAL_CAST" keccak 'SettlementExecuted(bytes32,bytes32,bytes32,address,address,bytes32,address,uint256,uint64)')"
  # ev_state <emitter> [reactive origin tx] [watch origin emitter] [commitment id override]: fixtures for one run on the
  # CURRENT gate: the callback tx carries Proven, the release tx carries Wracklined. EV_LEGACY=1: the pre-audit layout
  # (the callback tx carries Wracklined, commitment id from chain, emitter and key). EV_RELEASE_EID / EV_RELEASE_BLOCK /
  # EV_TOPIC (requiredTopic0 recorded by the gate) break one binding at a time.
  ev_state() {
    local emitter="$1" rtx_origin="${2:-$OTX}" listed="${3:-$1}" cid topic="${EV_TOPIC:-0}"
    fresh_state
    if [ "${EV_LEGACY:-0}" = 1 ]; then
      cid="${4:-$("$REAL_CAST" keccak "$("$REAL_CAST" abi-encode 'f(uint256,address,bytes32)' 11155111 "$emitter" "$KEY")")}"
    else
      cid="${4:-$("$REAL_CAST" keccak "$("$REAL_CAST" abi-encode 'f(uint256,address,bytes32,address,uint256)' 11155111 "$emitter" "$KEY" "$SPONSOR" "$topic")")}"
    fi
    EV_EMITTER="$emitter" EV_RTXO="$rtx_origin" EV_CID="$cid" EV_TOPIC="$topic" python3 - "$FAKE_STATE" <<'PY'
import json, os, subprocess, sys
S = sys.argv[1]; e = os.environ
cast = lambda *a: subprocess.check_output([e["REAL_CAST"], *a], text=True).strip()
w = lambda x: format(int(x, 16) if isinstance(x, str) else x, "064x")
pad = lambda a: "0x" + a[2:].lower().rjust(64, "0")
emit, otx, rtxo, key, cid = e["EV_EMITTER"], e["OTX"], e["EV_RTXO"], e["KEY"], e["EV_CID"]
t_cleara = e["T_CLEARA"]; watch = e["WATCH"]; gate = e["GATE"]; legacy = e.get("EV_LEGACY", "0") == "1"
t_seen = cast("keccak", "Seen(uint256,uint256,address,uint256,uint256)")
t_req = cast("keccak", "Requested(uint256,bytes32,uint256,uint256,uint256,uint256)")
t_w = cast("keccak", "Wracklined(bytes32,bytes32,address,address,uint128,uint256,bytes32,bool)")
t_p = cast("keccak", "Proven(bytes32,bytes32,uint256,uint256,bytes32)")
eid = cast("keccak", cast("abi-encode", "f(uint256,address,uint256,uint256)", "11155111", emit, otx, "243"))
kid = cast("keccak", cast("abi-encode", "f(uint256,address,bytes32)", "11155111", emit, key))
ben = "0x1d771ec828755949f4d3701647667f1f17051239"; tok = "0x00000000000000000000000000000000000070c1"; sponsor = e["SPONSOR"]
rec = lambda ev: {"address": gate, "topics": [t_w, cid, ev, pad(ben)], "data": "0x" + w(tok) + w(1500000) + w(340) + w(otx) + w(1), "logIndex": "0x0"}
def dump(name, obj): open(f"{S}/{name}", "w").write(json.dumps(obj))
dump(f"receipt_{otx}.json", {"status": "0x1", "blockNumber": "0x10", "logs": [{"address": emit, "topics": [t_cleara, key, "0x" + "0" * 64, "0x" + "0" * 64], "data": "0x", "logIndex": hex(243)}]})
dump(f"receipt_{e['RTX']}.json", {"status": "0x1", "blockNumber": "0x20", "logs": [
  {"address": watch, "topics": [t_seen, pad("0x5"), pad(hex(11155111)), pad(emit)], "data": "0x" + w(t_cleara) + w(rtxo), "logIndex": "0x0"},
  {"address": watch, "topics": [t_req, pad("0x5"), key, pad(hex(11155111))], "data": "0x" + w(340) + w(rtxo) + w(243), "logIndex": "0x1"},
  {"address": "0x8888888888888888888888888888888888888888", "topics": ["0x" + "ab" * 32, pad("0x1"), pad("0x2"), pad("0x3")], "data": "0x", "logIndex": "0x2"}]})
if legacy:
    dump(f"receipt_{e['DTX']}.json", {"status": "0x1", "blockNumber": "0x30", "logs": [rec(eid)]})
    open(f"{S}/bal_48", "w").write("1500000\n"); open(f"{S}/bal_47", "w").write("0\n")
else:
    dump(f"receipt_{e['DTX']}.json", {"status": "0x1", "blockNumber": "0x30", "logs": [
      {"address": gate, "topics": [t_p, eid, kid, pad(t_cleara)], "data": "0x" + w(340) + w(otx), "logIndex": "0x0"}]})
    rblock = int(e.get("EV_RELEASE_BLOCK", "64"))
    dump(f"receipt_{e['XTX']}.json", {"status": "0x1", "blockNumber": hex(rblock), "logs": [rec(e.get("EV_RELEASE_EID") or eid)]})
    open(f"{S}/bal_{rblock}", "w").write("1500000\n"); open(f"{S}/bal_{rblock - 1}", "w").write("0\n")
dump(f"tx_{e['DTX']}.json", {"from": "0xf9f61c1d3325e2d4abb55dd9e0db84f7a0d914b0", "to": "0x476f44b11f5c942c58f4c8e3d0300e5710743585", "input": cast("sig", "deliverCallback(uint8,bytes)") + "00", "gas": hex(400000)})
# commitmentOf: sponsor, beneficiary, token, amount, minOriginAmount, reclaimAfter, status (2 = Released), createdSeq, keyId, requiredTopic0
open(f"{S}/commitment", "w").write("0x" + w(sponsor) + w(ben) + w(tok) + w(1500000) + w(0) + w(1800000000) + w(2) + w(1) + w(kid) + w(int(e["EV_TOPIC"], 0)))
PY
    printf 'name=WracklineWatch\ngate=%s\norigin0=11155111|%s|%s\n' "$GATE" "$listed" "$("$REAL_CAST" to-dec "$T_CLEARA")" > "$FAKE_STATE/c_$WATCH"
    printf 'name=WracklineGate\nwatch=%s\ncommitment=%s\n' "$WATCH" "$(cat "$FAKE_STATE/commitment")" > "$FAKE_STATE/c_$GATE"
    printf 'name=Token\n' > "$FAKE_STATE/c_0x00000000000000000000000000000000000070c1"
    [ "$emitter" = "$MOCKE" ] && printf 'name=WracklineEmitter\n' > "$FAKE_STATE/c_$MOCKE"
    [ "$emitter" = "$MOCKE" ] || printf 'name=SettlementAdapterV2\n' > "$FAKE_STATE/c_$emitter"
  }
  export OTX RTX DTX XTX KEY WATCH GATE T_CLEARA SPONSOR
  ev() { run_fake "$TMP/eo" "$TMP/ee" bash "$ROOT/script/evidence.sh" --origin-tx "$OTX" --origin-chain sepolia --reactive-tx "$RTX" --dest-tx "$DTX" --release-tx "$XTX" --gate "$GATE" --watch "$WATCH" --real-origins "$REALF" "$@"; }
  ev_norelease() { run_fake "$TMP/eo" "$TMP/ee" bash "$ROOT/script/evidence.sh" --origin-tx "$OTX" --origin-chain sepolia --reactive-tx "$RTX" --dest-tx "$DTX" --gate "$GATE" --watch "$WATCH" --real-origins "$REALF" "$@"; }
  row_is() { grep -E "^$1 +$2" "$TMP/eo" >/dev/null; }

  ev_state "$EMIT"; ev
  [ "$RC" = 0 ] && has "$TMP/eo" "ORIGIN: REAL ORIGIN" && ok || bad "evidence: a real-origin run verifies ($(grep -E '^(FAIL|UNVER)' "$TMP/eo" | head -3))"
  row_is OK "  commitment id is this origin" && row_is OK "  event id is this origin log" && row_is OK "  watch Requested a callback" && ok || bad "evidence: every hop is bound by ids"
  for r in "  Proven event from the gate" "  proof's event id is this origin log" "  proof's key id is this origin's key" "  proof's outcome" "5 release tx" "  release came after the proof" "  release used the proof from hop 4" "  commitment and proof share the key" "  state delta"; do
    row_is OK "$r" && ok || bad "evidence: two-tx row '$r' is OK ($(grep -F -- "$r" "$TMP/eo" | head -1))"
  done
  grep -qF "commitmentOf(bytes32)" "$FAKE_STATE/calls" && grep -qF "routed(bytes32)" "$FAKE_STATE/calls" && ok || bad "evidence: the gate's commitment and proof are read back"
  ev_state "$EMIT"; ev_norelease
  [ "$RC" = 1 ] && row_is UNVERIFIED "5 release tx" && has "$TMP/eo" "only records a proof" && ok || bad "evidence: without --release-tx the payout is UNVERIFIED"
  EV_RELEASE_EID=0x$(printf 'e%.0s' {1..64}) ev_state "$EMIT"; ev
  [ "$RC" = 1 ] && row_is FAIL "  release used the proof from hop 4" && ok || bad "evidence: a release of another proof fails the binding"
  EV_RELEASE_BLOCK=40 ev_state "$EMIT"; ev
  [ "$RC" = 1 ] && row_is FAIL "  release came after the proof" && ok || bad "evidence: a release mined before the callback fails"
  EV_TOPIC=7 ev_state "$EMIT" "$OTX" "$EMIT" "$("$REAL_CAST" keccak "$("$REAL_CAST" abi-encode 'f(uint256,address,bytes32,address,uint256)' 11155111 "$EMIT" "$KEY" "$SPONSOR" 0)")"; ev
  [ "$RC" = 1 ] && row_is FAIL "  commitment id is this origin" && ok || bad "evidence: the commitment id must use the requiredTopic0 the gate recorded"
  EV_TOPIC=$("$REAL_CAST" keccak 'SagaRecovered(bytes32,address,uint256,string)') ev_state "$EMIT"; ev
  [ "$RC" = 0 ] && has "$TMP/eo" "topic 0x0f94649b9b" && ok || bad "evidence: an outcome-bound commitment id verifies with the recorded requiredTopic0"
  EV_LEGACY=1 ev_state "$EMIT"; ev_norelease
  [ "$RC" = 0 ] && has "$TMP/eo" "PRE-AUDIT GATE" && row_is OK "  commitment id is this origin" && ok || bad "evidence: a pre-audit run (Wracklined in the callback) still verifies, labelled ($(grep -E '^(FAIL|UNVER)' "$TMP/eo" | head -2))"
  ev_state "$MOCKE"; ev
  [ "$RC" = 1 ] && row_is FAIL "  ORIGIN" && has "$TMP/eo" "ORIGIN: MOCK EMITTER" && ok || bad "evidence: a mock run without --mock is labelled MOCK and fails (X-03)"
  hasnt "$TMP/eo" "REAL ORIGIN" && ok || bad "evidence: a mock run never says REAL ORIGIN"
  ev --mock
  [ "$RC" = 0 ] && has "$TMP/eo" "ORIGIN: MOCK EMITTER" && has "$TMP/eo" "Do not describe this run as a Cleara" && ok || bad "evidence: a mock run with --mock verifies as MOCK"
  ev_state "$EMIT"; ev --mock
  [ "$RC" = 1 ] && has "$TMP/eo" "--mock was given, but" && ok || bad "evidence: --mock on a real origin is a FAIL"
  : > "$REALF.empty"; ev_state "$EMIT"
  run_fake "$TMP/eo" "$TMP/ee" bash "$ROOT/script/evidence.sh" --origin-tx "$OTX" --origin-chain sepolia --reactive-tx "$RTX" --dest-tx "$DTX" --release-tx "$XTX" --gate "$GATE" --watch "$WATCH" --real-origins "$REALF.empty"
  [ "$RC" = 1 ] && has "$TMP/eo" "ORIGIN: UNRECOGNISED ORIGIN" && ok || bad "evidence: an emitter that is neither recorded nor a mock is UNRECOGNISED"
  ev_state "$EMIT" "0x$(printf '9%.0s' {1..64})"; ev
  [ "$RC" = 1 ] && row_is FAIL "  watch Seen this origin tx" && row_is FAIL "  watch Requested a callback" && ok || bad "evidence: a reactive tx for another origin tx fails the binding"
  ev_state "$EMIT" "$OTX" 0x00000000000000000000000000000000000000bb; ev
  [ "$RC" = 1 ] && row_is FAIL "  emitter is one of the watch" && ok || bad "evidence: an emitter the watch does not watch fails"
  ev_state "$EMIT" "$OTX" "$EMIT" "0x$(printf 'c%.0s' {1..64})"; ev
  [ "$RC" = 1 ] && row_is FAIL "  commitment id is this origin" && ok || bad "evidence: a commitment id from another key fails"
  ev_state "$EMIT"; FAKE_CHAIN_LASNA=1 ev
  [ "$RC" = 1 ] && row_is FAIL "0 Lasna RPC chain id" && ok || bad "evidence: a wrong chain id fails"
  run_fake "$TMP/eo" "$TMP/ee" bash "$ROOT/script/evidence.sh" --origin-tx "$OTX" --origin-chain sepolia --reactive-tx "$RTX" --dest-tx "$DTX" --release-tx 0x12 --gate "$GATE" --watch "$WATCH"
  [ "$RC" = 2 ] && ok || bad "evidence: a malformed --release-tx is a usage error"
else
  echo "skip: evidence.sh tests (python3 not on PATH)"
fi

# --- 6. preflight.sh (X-06, X-11) -----------------------------------------------------------------------------------
fresh_state
run_fake "$TMP/po" "$TMP/pe" env CLEARA_ADAPTER='0xD9cCCdDdFAf34b6F16dB33b934a03554813A7f6e --rpc-url http://evil.example' bash "$ROOT/script/preflight.sh" origins
[ "$RC" = 2 ] && has "$TMP/pe" "CLEARA_ADAPTER must be" && [ ! -s "$FAKE_STATE/calls" ] && ok || bad "preflight refuses an injected CLEARA_ADAPTER before any call (X-11)"
run_fake "$TMP/po" "$TMP/pe" env WATCH='0x12 34' bash "$ROOT/script/preflight.sh" health
[ "$RC" = 2 ] && ok || bad "preflight refuses a malformed WATCH"
run_fake "$TMP/po" "$TMP/pe" env LASNA_RPC=https://other.fake.test bash "$ROOT/script/preflight.sh" origins
[ "$RC" = 2 ] && has "$TMP/pe" "both set, to different URLs" && ok || bad "preflight refuses conflicting RPC names (X-06)"
run_fake "$TMP/po" "$TMP/pe" env -u RPC_LASNA LASNA_RPC=https://lasna.fake.test FAKE_CHAIN_LASNA=1 bash "$ROOT/script/preflight.sh" origins
has "$TMP/po" "Reactive Lasna: expected chain id 5318007, got '1'" && ok || bad "preflight uses the legacy alias and checks the chain id"


# preflight for the post-audit views: gate version, paused watch, breaker and clearing stacks.
PFG=0x00000000000000000000000000000000000ba7e0; PFW=0x00000000000000000000000000000000000a7c40
pf() { run_fake "$TMP/po" "$TMP/pe" env "$@"; }
fresh_state
printf 'name=WracklineGate\nproxy=0x476F44b11F5C942c58f4c8E3d0300E5710743585\nwatch=%s\ndelay=3600\n' "$PFW" > "$FAKE_STATE/c_$PFG"
printf 'name=WracklineWatch\ngate=%s\n' "$PFG" > "$FAKE_STATE/c_$PFW"
pf GATE="$PFG" WATCH="$PFW" bash "$ROOT/script/preflight.sh" gate
[ "$RC" = 1 ] && has "$TMP/po" "PRE-AUDIT gate" && ok || bad "preflight: a gate without MIN_RECLAIM_DELAY_FLOOR is reported pre-audit (exit $RC)"
printf 'floor=600\n' >> "$FAKE_STATE/c_$PFG"
pf GATE="$PFG" WATCH="$PFW" bash "$ROOT/script/preflight.sh" gate
[ "$RC" = 0 ] && has "$TMP/po" "post-audit version" && has "$TMP/po" "minimum reclaim delay is 3600 s" && ok || bad "preflight: a post-audit gate passes ($(grep FAIL "$TMP/po" | head -2))"
pf WATCH="$PFW" FAKE_CALL_active=false bash "$ROOT/script/preflight.sh" health
has "$TMP/po" "watch is PAUSED" && grep -qF 'skippedPaused()' "$FAKE_STATE/calls" && ok || bad "preflight: a paused watch is a FAIL and skippedPaused is read"

BW=0x00000000000000000000000000000000000b0a7c; BR=0x00000000000000000000000000000000000b0ece
breaker_state() { # breaker_state <unfreeze delay>
  fresh_state
  printf 'name=BreakerWatch\n' > "$FAKE_STATE/c_$BW"; echo "$BR" > "$FAKE_STATE/dest_$BW"
  printf 'name=BreakerReceiver\narg1=0x476F44b11F5C942c58f4c8E3d0300E5710743585\narg2=%s\narg3=0x1d771Ec828755949f4D3701647667F1F17051239\narg4=%s\n' "$BW" "$1" > "$FAKE_STATE/c_$BR"
}
breaker_state 3600; pf BREAKER_WATCH="$BW" RECEIVER="$BR" bash "$ROOT/script/preflight.sh" breaker
[ "$RC" = 0 ] && has "$TMP/po" "breaker watch is active" && has "$TMP/po" "unfreeze delay is 3600 s" && has "$TMP/po" "no guardian handover pending" && ok || bad "preflight breaker: a healthy stack passes ($(grep FAIL "$TMP/po" | head -2))"
breaker_state 60; pf BREAKER_WATCH="$BW" RECEIVER="$BR" bash "$ROOT/script/preflight.sh" breaker
[ "$RC" = 1 ] && has "$TMP/po" "below 600 s" && ok || bad "preflight breaker: an unfreeze delay below 600 s fails"
breaker_state 3600; pf BREAKER_WATCH="$BW" RECEIVER="$BR" FAKE_CALL_active=false bash "$ROOT/script/preflight.sh" breaker
[ "$RC" = 1 ] && has "$TMP/po" "breaker watch is PAUSED" && ok || bad "preflight breaker: a paused watch fails"
breaker_state 3600; pf BREAKER_WATCH="$BW" RECEIVER="$BR" FAKE_CALL_pendingGuardian=0x000000000000000000000000000000000000b0b0 bash "$ROOT/script/preflight.sh" breaker
[ "$RC" = 0 ] && has "$TMP/po" "WARN  guardian handover pending to 0x000000000000000000000000000000000000b0b0" && ok || bad "preflight breaker: a pending guardian handover is a WARN, not a FAIL"
pf BREAKER_WATCH='0x12 34' RECEIVER="$BR" bash "$ROOT/script/preflight.sh" breaker
[ "$RC" = 2 ] && ok || bad "preflight refuses a malformed BREAKER_WATCH"

CL=0x0000000000000000000000000000000000c1ed00; CV=0x0000000000000000000000000000000000c1fa00; CE=0x0000000000000000000000000000000000c1e900
clearing_state() {
  fresh_state
  printf 'name=ObligationLedger\narg1=0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271\narg2=0x1d771Ec828755949f4D3701647667F1F17051239\narg3=16\narg4=8\narg5=1\n' > "$FAKE_STATE/c_$CL"
  printf 'name=SettlementVault\narg1=0x476F44b11F5C942c58f4c8E3d0300E5710743585\narg2=%s\narg3=0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271\narg4=%s\narg5=3600\n' "$CE" "$CL" > "$FAKE_STATE/c_$CV"
  printf 'name=ClearingEngine\narg1=84532\narg2=%s\narg3=84532\narg4=%s\narg5=600000\narg6=8\n' "$CL" "$CV" > "$FAKE_STATE/c_$CE"
}
clearing_state; pf LEDGER="$CL" VAULT="$CV" ENGINE="$CE" bash "$ROOT/script/preflight.sh" clearing
[ "$RC" = 1 ] && has "$TMP/po" "ledger has NO vault bound" && has "$TMP/po" "bindVault" && ok || bad "preflight clearing: an unbound ledger fails and names bindVault (exit $RC)"
clearing_state; echo "$CV" > "$FAKE_STATE/vault_$CL"
pf LEDGER="$CL" VAULT="$CV" ENGINE="$CE" bash "$ROOT/script/preflight.sh" clearing
[ "$RC" = 0 ] && has "$TMP/po" "ledger is bound to the vault" && has "$TMP/po" "settlement deadline 3600 s" && has "$TMP/po" "engine clears up to 8 participants" && ok || bad "preflight clearing: a bound stack passes ($(grep FAIL "$TMP/po" | head -2))"
pf LEDGER="$CL" VAULT="$CV" ENGINE="$CE" FAKE_EPOCH=2 FAKE_CALL_unwindableAt=500 FAKE_NOW=1000 bash "$ROOT/script/preflight.sh" clearing
[ "$RC" = 0 ] && has "$TMP/po" "WARN  epoch 1 is past its settlement deadline" && ok || bad "preflight clearing: an unsettled epoch past its deadline is a WARN"
pf LEDGER="$CL" VAULT="$CV" ENGINE="$CE" FAKE_CALL_epochsFailed=2 bash "$ROOT/script/preflight.sh" clearing
[ "$RC" = 0 ] && has "$TMP/po" "WARN  2 epoch(s) failed" && ok || bad "preflight clearing: failed epochs are a WARN"
echo 0x00000000000000000000000000000000000dead0 > "$FAKE_STATE/vault_$CL"
pf LEDGER="$CL" VAULT="$CV" ENGINE="$CE" bash "$ROOT/script/preflight.sh" clearing
[ "$RC" = 1 ] && has "$TMP/po" "bindVault is one-shot" && ok || bad "preflight clearing: a ledger bound elsewhere fails"

echo "script guards: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
