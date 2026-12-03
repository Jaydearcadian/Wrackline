#!/usr/bin/env bash
# Re-hash the vendored sources and compare them with origins/vendor/MANIFEST.md. Exit 1 on any mismatch.
set -euo pipefail
cd "$(dirname "$0")/vendor"
bad=0
while IFS='|' read -r _ file _ _ sha _; do
  file="$(echo "$file" | tr -d ' `')"; sha="$(echo "$sha" | tr -d ' `')"
  [[ "$sha" =~ ^[0-9a-f]{64}$ ]] || continue
  got="$(sha256sum "$file" | cut -d' ' -f1)"
  if [ "$got" = "$sha" ]; then echo "vendor ok       $file"; else echo "VENDOR CHANGED  $file (got $got)" >&2; bad=1; fi
done < MANIFEST.md
exit $bad
