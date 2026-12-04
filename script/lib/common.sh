# shellcheck shell=bash
# Shared helpers for Wrackline's shell scripts (script/deploy.sh, script/evidence.sh, script/preflight.sh,
# origins/origins.sh, origins/verify-vendor.sh). Sourced, never run. Defines functions only.
#
# Portable to bash 3.2 (stock macOS) and BSD userland: no ${v,,}, no associative arrays, no GNU-only flags without a
# fallback. Tested by test/scripts/test-script-guards.sh.

# --- Shell and tools (X-09) ------------------------------------------------------------------------------------------

# wl_require_bash: bash 3.2 or newer, or exit 2.
wl_require_bash() {
  if [ -z "${BASH_VERSINFO:-}" ] || [ "${BASH_VERSINFO[0]}" -lt 3 ] || { [ "${BASH_VERSINFO[0]}" -eq 3 ] && [ "${BASH_VERSINFO[1]}" -lt 2 ]; }; then
    echo "bash 3.2 or newer is required (this is ${BASH_VERSION:-not bash})" >&2
    exit 2
  fi
}

# wl_need <cmd>...: every command is on PATH, or print which is missing and return 2.
wl_need() {
  local c
  for c in "$@"; do
    command -v "$c" >/dev/null 2>&1 || { echo "need '$c' on PATH" >&2; return 2; }
  done
}

wl_lc() { printf '%s' "$1" | tr 'A-Z' 'a-z'; }
wl_is_addr() { [[ "${1:-}" =~ ^0x[0-9a-fA-F]{40}$ ]]; }
wl_is_hash() { [[ "${1:-}" =~ ^0x[0-9a-fA-F]{64}$ ]]; }
wl_is_uint() { [[ "${1:-}" =~ ^[0-9]+$ ]]; }

# wl_uint_ge <a> <b>: a >= b for unsigned decimal integers of any length (no 64-bit overflow, no python).
wl_uint_ge() {
  local a="$1" b="$2"
  wl_is_uint "$a" && wl_is_uint "$b" || return 2
  a="$(printf '%s' "$a" | sed 's/^0*//')"; b="$(printf '%s' "$b" | sed 's/^0*//')"
  [ "${#a}" -ne "${#b}" ] && { [ "${#a}" -gt "${#b}" ]; return; }
  [ "$a" = "$b" ] || [[ "$a" > "$b" ]]
}

# --- Timeouts (X-08, X-09) -------------------------------------------------------------------------------------------
# GNU `timeout`, else Homebrew's `gtimeout`, else perl's alarm (present on stock macOS), else no timeout with a warning.
# A command that times out returns 124 in every mode (the perl fallback kills the child with TERM and exits 124).
WL_TIMEOUT_MODE=""
wl_timeout_init() {
  [ -n "$WL_TIMEOUT_MODE" ] && return 0
  if [ -n "${WL_FORCE_TIMEOUT_MODE:-}" ]; then WL_TIMEOUT_MODE="$WL_FORCE_TIMEOUT_MODE"
  elif command -v timeout >/dev/null 2>&1; then WL_TIMEOUT_MODE=timeout
  elif command -v gtimeout >/dev/null 2>&1; then WL_TIMEOUT_MODE=gtimeout
  elif command -v perl >/dev/null 2>&1; then WL_TIMEOUT_MODE=perl
  else
    WL_TIMEOUT_MODE=none
    echo "warning: no timeout, gtimeout or perl found; network and signing commands run without a time limit" >&2
  fi
}

# wl_timeout <seconds> <command> [args...]: run an external command with a time limit.
wl_timeout() {
  local secs="$1"; shift
  wl_timeout_init
  case "$WL_TIMEOUT_MODE" in
    timeout) timeout "$secs" "$@" ;;
    gtimeout) gtimeout "$secs" "$@" ;;
    perl) perl -e 'my $s = shift @ARGV; my $pid = fork; die "fork: $!" unless defined $pid;
                   if (!$pid) { exec @ARGV or exit 127 }
                   local $SIG{ALRM} = sub { kill "TERM", $pid; waitpid $pid, 0; exit 124 };
                   alarm $s; waitpid $pid, 0; exit(($? & 127) ? 128 + ($? & 127) : $? >> 8)' "$secs" "$@" ;;
    *) "$@" ;;
  esac
}
wl_timed_out() { [ "$1" = 124 ] || [ "$1" = 142 ]; }

# --- Hashing (X-09) --------------------------------------------------------------------------------------------------
# wl_sha256 <file>: the lowercase hex SHA-256 of a file. sha256sum, else shasum -a 256 (macOS), else openssl.
wl_sha256() {
  local out
  if command -v sha256sum >/dev/null 2>&1; then out="$(sha256sum "$1")" || return 1
  elif command -v shasum >/dev/null 2>&1; then out="$(shasum -a 256 "$1")" || return 1
  elif command -v openssl >/dev/null 2>&1; then out="$(openssl dgst -sha256 -r "$1")" || return 1
  else echo "need sha256sum, shasum or openssl" >&2; return 2; fi
  printf '%s\n' "${out%% *}" | tr 'A-F' 'a-f'
}

# --- RPC endpoints (X-06) --------------------------------------------------------------------------------------------
# One canonical name per chain, RPC_SEPOLIA / RPC_BASE_SEPOLIA / RPC_LASNA (as in .env.example). Accepted aliases: the
# older SEPOLIA_RPC / BASE_SEPOLIA_RPC / LASNA_RPC, and the SDK's WRACKLINE_RPC_*. If two of them are set to different
# URLs the scripts refuse to guess and exit 2.
WL_DEFAULT_RPC_SEPOLIA="https://ethereum-sepolia-rpc.publicnode.com"
WL_DEFAULT_RPC_BASE_SEPOLIA="https://sepolia.base.org"
WL_DEFAULT_RPC_LASNA="https://lasna-rpc.rnk.dev/"

# wl_resolve_rpc <canonical> <legacy> <sdk> <default>: prints the URL to use.
wl_resolve_rpc() {
  local v="" src="" n x
  for n in "$1" "$2" "$3"; do
    x="${!n:-}"
    [ -n "$x" ] || continue
    if [ -z "$v" ]; then v="$x"; src="$n"
    elif [ "$x" != "$v" ]; then
      echo "$src and $n are both set, to different URLs. Set only $1 (aliases: $2, $3)." >&2
      return 2
    fi
  done
  printf '%s' "${v:-$4}"
}

# wl_resolve_rpcs: sets RPC_SEPOLIA, RPC_BASE_SEPOLIA, RPC_LASNA and the legacy *_RPC names to the same values.
wl_resolve_rpcs() {
  RPC_SEPOLIA="$(wl_resolve_rpc RPC_SEPOLIA SEPOLIA_RPC WRACKLINE_RPC_SEPOLIA "$WL_DEFAULT_RPC_SEPOLIA")" || return 2
  RPC_BASE_SEPOLIA="$(wl_resolve_rpc RPC_BASE_SEPOLIA BASE_SEPOLIA_RPC WRACKLINE_RPC_BASE_SEPOLIA "$WL_DEFAULT_RPC_BASE_SEPOLIA")" || return 2
  RPC_LASNA="$(wl_resolve_rpc RPC_LASNA LASNA_RPC WRACKLINE_RPC_LASNA "$WL_DEFAULT_RPC_LASNA")" || return 2
  SEPOLIA_RPC="$RPC_SEPOLIA"; BASE_SEPOLIA_RPC="$RPC_BASE_SEPOLIA"; LASNA_RPC="$RPC_LASNA"
}

# wl_redact_url <url>: scheme://host[:port], plus "/…" if anything follows. A keyed URL never reaches a log (X-07).
wl_redact_url() {
  local u="$1" rest authority tail host
  case "$u" in *://*) ;; *) printf '%s' "(not a URL)"; return ;; esac
  rest="${u#*://}"
  authority="${rest%%[/?#]*}"
  tail="${rest#"$authority"}"
  host="${authority##*@}"
  if [ -n "$tail" ] && [ "$tail" != "/" ]; then printf '%s://%s/…' "${u%%://*}" "$host"; else printf '%s://%s' "${u%%://*}" "$host"; fi
}

# wl_show_rpcs: print the endpoints in use (redacted) to stderr.
wl_show_rpcs() {
  printf 'RPC_SEPOLIA=%s RPC_BASE_SEPOLIA=%s RPC_LASNA=%s\n' "$(wl_redact_url "$RPC_SEPOLIA")" "$(wl_redact_url "$RPC_BASE_SEPOLIA")" "$(wl_redact_url "$RPC_LASNA")" >&2
}

# wl_expect_chain <rpc> <chain id> <name>: the RPC reports exactly this chain id, or print why and return 1.
# Uses `cast` (the caller may wrap it with a timeout). Run before every signing command (X-02).
wl_expect_chain() {
  local id
  id="$(cast chain-id --rpc-url "$1" 2>/dev/null)" || { echo "$3: no chain id from $(wl_redact_url "$1")" >&2; return 1; }
  id="$(printf '%s' "$id" | tr -d '[:space:]')"
  [ "$id" = "$2" ] || { echo "$3: expected chain id $2, got ${id:-none} from $(wl_redact_url "$1"). Nothing was signed." >&2; return 1; }
}

# --- Secrets (X-07) --------------------------------------------------------------------------------------------------
wl_file_mode() { stat -c %a "$1" 2>/dev/null || stat -f %Lp "$1" 2>/dev/null; }
wl_abs_path() { local d; d="$(cd "$(dirname "$1")" 2>/dev/null && pwd -P)" || return 1; printf '%s/%s' "$d" "$(basename "$1")"; }

# wl_check_secret_file <name> <path> <repo root>: a password file must be a readable regular file, outside the
# repository, with mode 600 or 400. Never prints the contents. Returns 2 with the reason otherwise.
wl_check_secret_file() {
  local name="$1" path="$2" root abs mode
  [ -n "$path" ] || { echo "$name is empty" >&2; return 2; }
  [ -f "$path" ] && [ -r "$path" ] || { echo "$name ($path) is not a readable file" >&2; return 2; }
  root="$(cd "$3" && pwd -P)"; abs="$(wl_abs_path "$path")" || { echo "$name: cannot resolve $path" >&2; return 2; }
  case "$abs/" in "$root"/*) echo "$name ($path) is inside the repository. Move it outside $root." >&2; return 2 ;; esac
  mode="$(wl_file_mode "$path")"
  case "$mode" in 600|400) ;; *) echo "$name ($path) has mode ${mode:-unknown}; run: chmod 600 \"$path\"" >&2; return 2 ;; esac
}

# wl_json_field <json> <key>: the string value of "key" in a flat JSON object (forge create --json), without python.
# The key is a fixed name chosen by the caller, never input.
wl_json_field() { printf '%s' "$1" | tr -d '\n\r\t ' | sed -n "s/.*\"$2\":\"\([^\"]*\)\".*/\1/p" | head -n 1; }

# --- Text written to tracked files (X-11) ----------------------------------------------------------------------------
# wl_table_cell <text>: safe in one markdown table cell: no "|", no newline or carriage return, at most 200 characters.
wl_table_cell() { printf '%s' "$1" | tr '|\r\n\t' '/   ' | cut -c1-200; }

# wl_is_label <text>: a run label: 1-64 of [A-Za-z0-9._-].
wl_is_label() { [[ "${1:-}" =~ ^[A-Za-z0-9._-]{1,64}$ ]]; }
