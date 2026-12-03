#!/usr/bin/env bash
# Wrackline evidence reader. Read-only: it never signs or sends anything.
#
# Given the transaction hashes of one run, it reads each hop BACK from the chains and prints a table a stranger can
# re-run. It does not trust any hash you give it: every row is checked against chain state, and anything it cannot
# confirm is printed as UNVERIFIED, never as OK.
#
#   script/evidence.sh --origin-tx 0x.. --origin-chain sepolia|base \
#                      --reactive-tx 0x.. \
#                      --dest-tx 0x.. \
#                      --gate 0x.. --watch 0x.. [--mock]
#
#   --origin-tx     tx that emitted the origin event (Sepolia for Cleara, Base Sepolia for Talos)
#   --reactive-tx   the Lasna transaction in which react() ran. Find it on Reactscan by the origin tx hash.
#   --dest-tx       the Base Sepolia tx in which the gate paid out
#   --mock          the origin was the WracklineEmitter mock. Recorded in the output. Never omit it for a mock run.
#
# Chain RPCs: SEPOLIA_RPC BASE_SEPOLIA_RPC LASNA_RPC (public defaults).
# Exit status: 0 = every hop verified, 1 = at least one hop failed or is unverified, 2 = usage error.

set -uo pipefail

SEPOLIA_RPC="${SEPOLIA_RPC:-https://ethereum-sepolia-rpc.publicnode.com}"
BASE_SEPOLIA_RPC="${BASE_SEPOLIA_RPC:-https://sepolia.base.org}"
LASNA_RPC="${LASNA_RPC:-https://lasna-rpc.rnk.dev/}"
SYSTEM=0x8888888888888888888888888888888888888888
PROXY_DEST=0x476F44b11F5C942c58f4c8E3d0300E5710743585   # Base Sepolia callback proxy (Reactive "Origins & Destinations")

ORIGIN_TX=""; ORIGIN_CHAIN=""; REACTIVE_TX=""; DEST_TX=""; GATE=""; WATCH=""; MOCK=0
while [ $# -gt 0 ]; do
  case "$1" in
    --origin-tx) ORIGIN_TX="$2"; shift 2 ;;
    --origin-chain) ORIGIN_CHAIN="$2"; shift 2 ;;
    --reactive-tx) REACTIVE_TX="$2"; shift 2 ;;
    --dest-tx) DEST_TX="$2"; shift 2 ;;
    --gate) GATE="$2"; shift 2 ;;
    --watch) WATCH="$2"; shift 2 ;;
    --mock) MOCK=1; shift ;;
    -h|--help) sed -n 2,22p "$0"; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

command -v cast >/dev/null 2>&1 || { echo "cast (Foundry) not found" >&2; exit 2; }

# Every chain call is bounded. A missing transaction or a stalled RPC must read as UNVERIFIED, never hang the run.
CAST_TIMEOUT="${CAST_TIMEOUT:-25}"
cast() { timeout "$CAST_TIMEOUT" "$(type -P cast)" "$@"; }
is_hash() { [[ "${1:-}" =~ ^0x[0-9a-fA-F]{64}$ ]]; }
is_addr() { [[ "${1:-}" =~ ^0x[0-9a-fA-F]{40}$ ]]; }
for h in "$ORIGIN_TX" "$REACTIVE_TX" "$DEST_TX"; do is_hash "$h" || { echo "need three 32-byte tx hashes (see --help)" >&2; exit 2; }; done
is_addr "$GATE" && is_addr "$WATCH" || { echo "need --gate and --watch addresses" >&2; exit 2; }
case "$ORIGIN_CHAIN" in sepolia) ORIGIN_RPC="$SEPOLIA_RPC"; ORIGIN_ID=11155111 ;; base) ORIGIN_RPC="$BASE_SEPOLIA_RPC"; ORIGIN_ID=84532 ;; *) echo "--origin-chain must be sepolia or base" >&2; exit 2 ;; esac

BAD=0
row() { printf '%-9s %-44s %s\n' "$1" "$2" "$3"; }
good() { row "OK" "$1" "$2"; }
fail() { row "FAIL" "$1" "$2"; BAD=1; }
unv()  { row "UNVERIFIED" "$1" "$2"; BAD=1; }
note() { row "NOTE" "$1" "$2"; }
lc() { echo "$1" | tr 'A-F' 'a-f'; }

# topic0 of Wracklined, derived from the event's full parameter-type list (indexed ones included, in order).
# test/EvidenceSelector.t.sol fails the build if this string ever drifts from the contract.
T_WRACKLINED="$(cast keccak 'Wracklined(bytes32,bytes32,address,address,uint128,uint256,bytes32,bool)')"

echo "# Wrackline evidence readback"
echo "# generated: $(date -u +%Y-%m-%dT%H:%M:%SZ)   origin: $([ $MOCK -eq 1 ] && echo 'MOCK EMITTER (WracklineEmitter). Proves the loop and the gate. Does NOT prove Cleara/Talos integration.' || echo 'REAL ORIGIN')"
echo
row "STATUS" "HOP" "READBACK"
row "------" "---" "--------"

# 1. Origin transaction -------------------------------------------------------------------------------------------
orec="$(cast receipt "$ORIGIN_TX" --rpc-url "$ORIGIN_RPC" --json 2>/dev/null || true)"
if [ -z "$orec" ]; then
  unv "1 origin tx ($ORIGIN_CHAIN)" "no receipt found for $ORIGIN_TX"
else
  ostatus="$(echo "$orec" | python3 -c 'import json,sys; print(int(json.load(sys.stdin)["status"],16))' 2>/dev/null)"
  oblock="$(echo "$orec" | python3 -c 'import json,sys; print(int(json.load(sys.stdin)["blockNumber"],16))' 2>/dev/null)"
  [ "$ostatus" = "1" ] && good "1 origin tx ($ORIGIN_CHAIN, chain $ORIGIN_ID)" "success, block $oblock" || fail "1 origin tx" "reverted (status $ostatus)"
  # which known topic did it emit
  topics="$(echo "$orec" | python3 -c '
import json,sys
r=json.load(sys.stdin)
for l in r["logs"]: print(l["address"].lower(), l["topics"][0].lower() if l["topics"] else "-", len(l["topics"]))' 2>/dev/null)"
  tc="$(cast keccak 'SettlementExecuted(bytes32,bytes32,bytes32,address,address,bytes32,address,uint256,uint64)')"
  tr="$(cast keccak 'SagaRecovered(bytes32,address,uint256,string)')"
  tb="$(cast keccak 'SagaRolledBack(bytes32,address,uint256,string)')"
  hit="$(echo "$topics" | grep -iE "$(lc "${tc#0x}")|$(lc "${tr#0x}")|$(lc "${tb#0x}")" | head -1)"
  [ -n "$hit" ] && good "  origin event emitted" "$hit (address topic0 topicCount)" || fail "  origin event emitted" "no SettlementExecuted / SagaRecovered / SagaRolledBack log in this tx"
fi

# 2. Reactive transaction -----------------------------------------------------------------------------------------
rrec="$(cast receipt "$REACTIVE_TX" --rpc-url "$LASNA_RPC" --json 2>/dev/null || true)"
if [ -z "$rrec" ]; then
  unv "2 reactive tx (Lasna)" "no receipt for $REACTIVE_TX (wrong hash, or react() not yet run)"
  note "3 system contract getCallbacks record" "cannot be checked without a reactive tx"
else
  rstatus="$(echo "$rrec" | python3 -c 'import json,sys; print(int(json.load(sys.stdin)["status"],16))' 2>/dev/null)"
  [ "$rstatus" = "1" ] && good "2 reactive tx (Lasna 5318007)" "success" || fail "2 reactive tx" "status $rstatus"
  rto="$(echo "$rrec" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("to") or "")' 2>/dev/null)"
  logs_from_watch="$(echo "$rrec" | python3 -c '
import json,sys
w=sys.argv[1].lower()
r=json.load(sys.stdin)
print(sum(1 for l in r["logs"] if l["address"].lower()==w))' "$WATCH" 2>/dev/null)"
  [ "${logs_from_watch:-0}" -gt 0 ] && good "  watch emitted logs in this tx" "$logs_from_watch log(s) from $WATCH (Seen / Requested)" || fail "  watch emitted logs in this tx" "none from $WATCH. react() did not run for our contract in this tx"
  callbacks_req="$(echo "$rrec" | python3 -c '
import json,sys
sysaddr=sys.argv[1].lower()
r=json.load(sys.stdin)
print(sum(1 for l in r["logs"] if l["address"].lower()==sysaddr and len(l["topics"])==4))' "$SYSTEM" 2>/dev/null)"
  [ "${callbacks_req:-0}" -gt 0 ] && good "  CallbackRequest emitted by system contract" "$callbacks_req request(s)" || fail "  CallbackRequest emitted by system contract" "none: the watch did not request a callback in this tx"

  # 3. The system contract's own record of delivery ---------------------------------------------------------------
  rec="$(cast call $SYSTEM 'getCallbacks(uint256)((uint256,address,uint256,uint256,uint256,bytes)[])' "$REACTIVE_TX" --rpc-url "$LASNA_RPC" 2>/dev/null || true)"
  if [ -z "$rec" ] || [ "$rec" = "[]" ]; then
    note "3 system contract getCallbacks record" "empty. NOT used as the delivery proof: it stayed empty for deliveries that hop 4 shows went through the proxy. The docs say empty means 'not recorded yet'. Delivery is proven by the proxy row below."
  else
    good "3 system contract delivery record" "$(echo "$rec" | head -c 220)"
  fi
fi

# 4. Destination transaction --------------------------------------------------------------------------------------
drec="$(cast receipt "$DEST_TX" --rpc-url "$BASE_SEPOLIA_RPC" --json 2>/dev/null || true)"
if [ -z "$drec" ]; then
  unv "4 destination tx (Base Sepolia)" "no receipt for $DEST_TX"
else
  dstatus="$(echo "$drec" | python3 -c 'import json,sys; print(int(json.load(sys.stdin)["status"],16))' 2>/dev/null)"
  dblock="$(echo "$drec" | python3 -c 'import json,sys; print(int(json.load(sys.stdin)["blockNumber"],16))' 2>/dev/null)"
  [ "$dstatus" = "1" ] && good "4 destination tx (Base Sepolia 84532)" "success, block $dblock" || fail "4 destination tx" "status $dstatus"

  # Delivery path: the destination tx must be a call to the callback proxy's deliverCallback, not a direct call.
  dtx="$(cast tx "$DEST_TX" --rpc-url "$BASE_SEPOLIA_RPC" --json 2>/dev/null || true)"
  dinfo="$(echo "$dtx" | python3 -c '
import json,sys
try:
    d=json.load(sys.stdin); d=d.get("data",d); d=d[0] if isinstance(d,list) else d
    print(d["from"].lower(),d["to"].lower(),d["input"][:10],int(d["gas"],16))
except Exception: pass' 2>/dev/null)"
  if [ -n "$dinfo" ]; then
    read -r dfrom dto dsel dgas <<<"$dinfo"
    want_sel="$(cast sig 'deliverCallback(uint8,bytes)')"
    if [ "$dto" = "$(lc "$PROXY_DEST")" ] && [ "$dsel" = "$want_sel" ]; then
      good "  delivered through the callback proxy" "to proxy $PROXY_DEST, deliverCallback($want_sel), sent by $dfrom, tx gas limit $dgas"
    else
      fail "  delivered through the callback proxy" "tx went to $dto with selector $dsel, expected the proxy $PROXY_DEST and $want_sel. This was not a network delivery"
    fi
  else
    unv "  delivered through the callback proxy" "could not read the destination transaction"
  fi

  info="$(echo "$drec" | python3 -c '
import json,sys
gate=sys.argv[1].lower(); topic=sys.argv[2].lower()
r=json.load(sys.stdin)
for l in r["logs"]:
    if l["address"].lower()==gate and l["topics"] and l["topics"][0].lower()==topic:
        d=l["data"][2:]
        words=[d[i:i+64] for i in range(0,len(d),64)]
        # data: token, amount, originAmount, originTxHash, delivered
        print("|".join([l["topics"][1],l["topics"][2],"0x"+l["topics"][3][-40:],"0x"+words[0][-40:],str(int(words[1],16)),str(int(words[2],16)),"0x"+words[3],str(int(words[4],16))]))
        break' "$GATE" "$T_WRACKLINED" 2>/dev/null)"
  if [ -z "$info" ]; then
    fail "  Wracklined receipt from the gate" "no Wracklined log from $GATE in this tx"
  else
    IFS='|' read -r cid eid ben tok amt oamt otx delivered <<<"$info"
    good "  Wracklined receipt from the gate" "commitment ${cid:0:14}.. event ${eid:0:14}.."
    good "  beneficiary / token / payout" "$ben  token $tok  payout $amt"
    good "  origin amount reported" "$oamt (origin units, NOT the payout)"
    [ "$delivered" = "1" ] && good "  direct delivery" "true: beneficiary was paid in this tx" || fail "  direct delivery" "false: the transfer failed and the payout sits in escrow. Beneficiary must claim()."
    # the origin tx hash inside the receipt must be the origin tx we were given
    [ "$(lc "$otx")" = "$(lc "$ORIGIN_TX")" ] && good "  receipt names the origin tx we cited" "matches" || fail "  receipt names the origin tx we cited" "receipt says $otx, you cited $ORIGIN_TX"
    # the payout is a real state change
    bal="$(cast call "$tok" 'balanceOf(address)(uint256)' "$ben" --rpc-url "$BASE_SEPOLIA_RPC" --block "$dblock" 2>/dev/null | awk '{print $1}')"
    pre="$(cast call "$tok" 'balanceOf(address)(uint256)' "$ben" --rpc-url "$BASE_SEPOLIA_RPC" --block $((dblock-1)) 2>/dev/null | awk '{print $1}')"
    if [ -n "${bal:-}" ] && [ -n "${pre:-}" ]; then
      delta=$(python3 -c "print(int('$bal')-int('$pre'))")
      [ "$delta" = "$amt" ] && good "  state delta (beneficiary balance)" "+$delta  ($pre -> $bal)  equals the receipt's payout" || fail "  state delta (beneficiary balance)" "delta $delta but the receipt says $amt"
    else unv "  state delta (beneficiary balance)" "could not read historic balances (RPC may not serve archive state)"; fi
  fi
fi

# 5. Gate still sound ---------------------------------------------------------------------------------------------
sender="$(cast call "$GATE" '_CALLBACK_SENDER()(address)' --rpc-url "$BASE_SEPOLIA_RPC" 2>/dev/null || true)"
[ "$(lc "$sender")" = "$(lc "$WATCH")" ] && good "5 gate trusts exactly this watch" "$sender" || fail "5 gate trusts exactly this watch" "gate trusts '$sender', watch is $WATCH"
bound="$(cast call "$WATCH" 'gate()(address)' --rpc-url "$LASNA_RPC" 2>/dev/null || true)"
[ "$(lc "$bound")" = "$(lc "$GATE")" ] && good "  watch points at this gate" "$bound" || fail "  watch points at this gate" "watch.gate() is '$bound'"

echo
if [ $MOCK -eq 1 ]; then echo "NOTE: origin was the MOCK emitter. Do not describe this run as a Cleara or Talos integration."; fi
if [ $BAD -eq 0 ]; then echo "RESULT: every hop verified from chain state."; else echo "RESULT: NOT fully verified. Fix every FAIL and UNVERIFIED row before citing this run."; fi
exit $BAD
