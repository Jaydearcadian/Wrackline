#!/usr/bin/env bash
# Re-hash the vendored sources and compare them with origins/vendor/MANIFEST.md. Exit 1 on any mismatch.
#
# It fails (X-10) when a listed file is changed or missing, when the manifest lists fewer than EXPECTED_ROWS files (a
# manifest with no valid rows used to pass), and when vendor/ holds a file the manifest does not list (forge would
# compile an unlisted .sol, because src = vendor/<x>).
#   VENDOR_DIR [origins/vendor]   EXPECTED_ROWS [4]
set -euo pipefail
# shellcheck source=../script/lib/common.sh
source "$(cd "$(dirname "$0")/.." && pwd)/script/lib/common.sh"
wl_require_bash
cd "${VENDOR_DIR:-$(dirname "$0")/vendor}"
EXPECTED_ROWS="${EXPECTED_ROWS:-4}"
[ -f MANIFEST.md ] || { echo "VENDOR MANIFEST MISSING  $(pwd)/MANIFEST.md" >&2; exit 1; }

bad=0; rows=0; listed=""
while IFS='|' read -r _ file _ _ sha _; do
  file="$(printf '%s' "$file" | tr -d ' `')"; sha="$(printf '%s' "$sha" | tr -d ' `')"
  [[ "$sha" =~ ^[0-9a-f]{64}$ ]] || continue
  rows=$((rows + 1)); listed="$listed$file"$'\n'
  case "$file" in /*|*..*|"") echo "VENDOR BAD PATH  $file" >&2; bad=1; continue ;; esac
  if [ ! -f "$file" ]; then echo "VENDOR MISSING  $file" >&2; bad=1; continue; fi
  got="$(wl_sha256 "$file")"
  if [ "$got" = "$sha" ]; then echo "vendor ok       $file"; else echo "VENDOR CHANGED  $file (got $got)" >&2; bad=1; fi
done < MANIFEST.md

if [ "$rows" -ne "$EXPECTED_ROWS" ]; then
  echo "VENDOR MANIFEST has $rows verifiable row(s), expected $EXPECTED_ROWS. Nothing counts as verified." >&2
  bad=1
fi

# Every file under vendor/ except the manifest itself must be listed.
while IFS= read -r f; do
  f="${f#./}"
  [ "$f" = "MANIFEST.md" ] && continue
  grep -Fxq -- "$f" <<<"$listed" || { echo "VENDOR UNLISTED $f (not in MANIFEST.md)" >&2; bad=1; }
done < <(find . -type f | LC_ALL=C sort)

[ "$bad" -eq 0 ] && echo "vendor: $rows of $EXPECTED_ROWS files verified, no unlisted files"
exit "$bad"
