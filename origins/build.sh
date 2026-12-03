#!/usr/bin/env bash
# Build the vendored Cleara and Talos contracts with their own compiler settings.
# Output: origins/out-cleara and origins/out-talos (git-ignored).
set -euo pipefail
cd "$(dirname "$0")"
command -v forge >/dev/null || { echo "forge not found" >&2; exit 2; }
./verify-vendor.sh
FOUNDRY_PROFILE=cleara forge build --root . 2>&1 | grep -vE "^warning|^\s+[│╭╰]|help:|━|^\s*$|^Note" | tail -5
FOUNDRY_PROFILE=talos  forge build --root . 2>&1 | grep -vE "^warning|^\s+[│╭╰]|help:|━|^\s*$|^Note" | tail -5
for a in out-cleara/SettlementAdapterV2.sol/SettlementAdapterV2.json out-cleara/MockERC20.sol/MockERC20.json \
         out-talos/TalosSagaVault.sol/TalosSagaVault.json out-talos/TestUsdc.sol/TestUsdc.json; do
  [ -s "$a" ] && echo "built  $a" || { echo "MISSING $a" >&2; exit 1; }
done
