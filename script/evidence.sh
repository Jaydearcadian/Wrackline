#!/usr/bin/env bash
# Wrackline evidence reader. Read-only: it never signs or sends anything.
#
# Given the transaction hashes of one run, it reads each hop BACK from the chains and prints a table a stranger can
# re-run. It does not trust any hash you give it: every row is checked against chain state, and anything it cannot
# confirm is printed as UNVERIFIED, never as OK.
#
#   script/evidence.sh --origin-tx 0x.. --origin-chain sepolia|base \
#                      --reactive-tx 0x.. \
#                      --dest-tx 0x.. --release-tx 0x.. \
#                      --gate 0x.. --watch 0x.. [--mock] [--real-origins <file>]
#
#   --origin-tx     tx that emitted the origin event (Sepolia for SettlementDesk, Base Sepolia for SagaDesk)
#   --reactive-tx   the Lasna transaction in which react() ran. Find it on Reactscan by the origin tx hash.
#   --dest-tx       the Base Sepolia CALLBACK tx (through the callback proxy). On the current gate it records the proof:
#                   the gate's Proven event. Alias: --callback-tx.
#   --release-tx    the Base Sepolia tx that called release(commitmentId, eventId): the gate's Wracklined receipt and the
#                   payout. Required for the current gate (audit C-05: the callback no longer pays). Without it the payout
#                   rows are UNVERIFIED.
#   --mock          you expect the origin to be the WracklineEmitter mock. The label is decided from the chain, not
#                   from this flag: a mismatch either way is a FAIL.
#   --real-origins  env file recording the origin deployments (SETTLEMENT_DESK on Sepolia, SAGA_DESK on Base
#                   Sepolia). Default: deployments/origins.env (written by script/drive.sh deploy-origins).
#
# How the origin is labelled (X-03). The emitter is the address of the origin log in the origin tx, and it must be one
# of the watch's own origins (watch.originAt) for that chain and topic.
#   REAL ORIGIN            the emitter equals the recorded real origin deployment for that chain
#   MOCK EMITTER           the emitter's NOTICE() says "MOCK ORIGIN" (src/harness/WracklineEmitter.sol)
#   UNRECOGNISED ORIGIN    anything else: FAIL
# How the hops are bound. The reactive tx must carry the watch's Seen and Requested logs for exactly this origin tx,
# emitter, key and log index. The callback tx must carry the gate's Proven event whose eventId and keyId are derived from
# this origin chain, emitter, key, tx and log index, with the origin's topic0. The release tx must carry a Wracklined
# receipt for that same eventId, mined at or after the callback, for a commitment whose id derives from this origin's key
# and the sponsor and requiredTopic0 the gate recorded, with the proof's keyId. Every RPC must report its chain id.
#
# Pre-audit gates (the retired contracts of docs/EVIDENCE.md) paid in the callback itself: their callback tx carries
# Wracklined and no Proven. That layout is recognised from the chain, verified the old way (commitment id from chain,
# emitter and key), and labelled PRE-AUDIT GATE. Give it no --release-tx.
#
# Chain RPCs: RPC_SEPOLIA RPC_BASE_SEPOLIA RPC_LASNA (aliases SEPOLIA_RPC, BASE_SEPOLIA_RPC, LASNA_RPC, WRACKLINE_RPC_*;
# public defaults). Needs cast and python3.
# Exit status: 0 = every hop verified, 1 = at least one hop failed or is unverified, 2 = usage error.

set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=lib/common.sh
source "$ROOT/script/lib/common.sh"
wl_require_bash
wl_resolve_rpcs || exit 2
SYSTEM=0x8888888888888888888888888888888888888888
PROXY_DEST=0x476F44b11F5C942c58f4c8E3d0300E5710743585   # Base Sepolia callback proxy (Reactive "Origins & Destinations")

ORIGIN_TX=""; ORIGIN_CHAIN=""; REACTIVE_TX=""; DEST_TX=""; RELEASE_TX=""; GATE=""; WATCH=""; MOCK=0
REAL_ORIGINS="$ROOT/deployments/origins.env"
while [ $# -gt 0 ]; do
  case "$1" in
    --origin-tx) ORIGIN_TX="${2:-}"; shift 2 ;;
    --origin-chain) ORIGIN_CHAIN="${2:-}"; shift 2 ;;
    --reactive-tx) REACTIVE_TX="${2:-}"; shift 2 ;;
    --dest-tx|--callback-tx) DEST_TX="${2:-}"; shift 2 ;;
    --release-tx) RELEASE_TX="${2:-}"; shift 2 ;;
    --gate) GATE="${2:-}"; shift 2 ;;
    --watch) WATCH="${2:-}"; shift 2 ;;
    --real-origins) REAL_ORIGINS="${2:-}"; shift 2 ;;
    --mock) MOCK=1; shift ;;
    -h|--help) awk 'NR > 1 && !/^#/ { exit } NR > 1' "$0"; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

wl_need cast python3 || exit 2

# Every chain call is bounded. A missing transaction or a stalled RPC must read as UNVERIFIED, never hang the run.
CAST_TIMEOUT="${CAST_TIMEOUT:-25}"
CAST_BIN="$(type -P cast)"
cast() { wl_timeout "$CAST_TIMEOUT" "$CAST_BIN" "$@"; }
is_hash() { wl_is_hash "$@"; }
is_addr() { wl_is_addr "$@"; }
for h in "$ORIGIN_TX" "$REACTIVE_TX" "$DEST_TX"; do is_hash "$h" || { echo "need --origin-tx, --reactive-tx and --dest-tx as 32-byte tx hashes (see --help)" >&2; exit 2; }; done
[ -z "$RELEASE_TX" ] || is_hash "$RELEASE_TX" || { echo "--release-tx must be a 32-byte tx hash" >&2; exit 2; }
is_addr "$GATE" && is_addr "$WATCH" || { echo "need --gate and --watch addresses" >&2; exit 2; }
case "$ORIGIN_CHAIN" in
  sepolia) ORIGIN_RPC="$RPC_SEPOLIA"; ORIGIN_ID=11155111; REAL_KEY=SETTLEMENT_DESK ;;
  base) ORIGIN_RPC="$RPC_BASE_SEPOLIA"; ORIGIN_ID=84532; REAL_KEY=SAGA_DESK ;;
  *) echo "--origin-chain must be sepolia or base" >&2; exit 2 ;;
esac
REAL_ORIGIN=""
if [ -f "$REAL_ORIGINS" ]; then
  REAL_ORIGIN="$(grep -E "^${REAL_KEY}=" "$REAL_ORIGINS" | tail -1 | cut -d= -f2- | tr -d '[:space:]')"
  is_addr "$REAL_ORIGIN" || REAL_ORIGIN=""
fi

BAD=0
row() { printf '%-10s %-44s %s\n' "$1" "$2" "$3"; }
good() { row "OK" "$1" "$2"; }
fail() { row "FAIL" "$1" "$2"; BAD=1; }
unv()  { row "UNVERIFIED" "$1" "$2"; BAD=1; }
note() { row "NOTE" "$1" "$2"; }
lc() { wl_lc "$1"; }
# py <program> [args...]: run a small python program on stdin; values reach it through sys.argv, never the source (X-11).
py() { local prog="$1"; shift; python3 -c "$prog" "$@" 2>/dev/null; }
# int_eq <a> <b>: two integers (decimal or 0x hex) are equal.
int_eq() { py 'import sys; sys.exit(0 if int(sys.argv[1],0)==int(sys.argv[2],0) else 1)' "$1" "$2" </dev/null; }
strip_cast() { printf '%s' "$1" | sed -e 's/ \[[^]]*\]//g' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//'; }

# topic0 of Wracklined, derived from the event's full parameter-type list (indexed ones included, in order).
# test/EvidenceSelector.t.sol fails the build if this string ever drifts from the contract.
T_WRACKLINED="$(cast keccak 'Wracklined(bytes32,bytes32,address,address,uint128,uint256,bytes32,bool)')"
T_PROVEN="$(cast keccak 'Proven(bytes32,bytes32,uint256,uint256,bytes32)')"
T_SEEN="$(cast keccak 'Seen(uint256,uint256,address,uint256,uint256)')"
T_REQUESTED="$(cast keccak 'Requested(uint256,bytes32,uint256,uint256,uint256,uint256)')"
T_SETTLE="$(cast keccak 'SettlementExecuted(bytes32,address,address,address,uint256)')"
T_REC="$(cast keccak 'SagaRecovered(bytes32,address,uint256,string)')"
T_RB="$(cast keccak 'SagaRolledBack(bytes32,address,uint256,string)')"

echo "# Wrackline evidence readback"
echo "# generated: $(date -u +%Y-%m-%dT%H:%M:%SZ)   origin: decided from chain state (see the ORIGIN row and the last line)"
echo "# RPCs: sepolia $(wl_redact_url "$RPC_SEPOLIA")  base $(wl_redact_url "$RPC_BASE_SEPOLIA")  lasna $(wl_redact_url "$RPC_LASNA")"
echo
row "STATUS" "HOP" "READBACK"
row "------" "---" "--------"

# 0. Each RPC is the chain it claims to be -----------------------------------------------------------------------
chain_is() { # rpc expected label
  local id; id="$(cast chain-id --rpc-url "$1" 2>/dev/null | tr -d '[:space:]')"
  if [ "$id" = "$2" ]; then good "0 $3 RPC chain id" "$id"; else fail "0 $3 RPC chain id" "expected $2, got '${id:-unreachable}'. Receipts from this RPC are not evidence"; fi
}
chain_is "$ORIGIN_RPC" "$ORIGIN_ID" "origin ($ORIGIN_CHAIN)"
chain_is "$RPC_LASNA" 5318007 "Lasna"
[ "$ORIGIN_CHAIN" = base ] || chain_is "$RPC_BASE_SEPOLIA" 84532 "Base Sepolia"

# 1. Origin transaction -------------------------------------------------------------------------------------------
EMITTER=""; OKEY=""; OLOGIDX=""; LABEL="UNVERIFIED (no origin log read)"
orec="$(cast receipt "$ORIGIN_TX" --rpc-url "$ORIGIN_RPC" --json 2>/dev/null || true)"
if [ -z "$orec" ]; then
  unv "1 origin tx ($ORIGIN_CHAIN)" "no receipt found for $ORIGIN_TX"
else
  ostatus="$(printf '%s' "$orec" | py 'import json,sys; print(int(json.load(sys.stdin)["status"],16))')"
  oblock="$(printf '%s' "$orec" | py 'import json,sys; print(int(json.load(sys.stdin)["blockNumber"],16))')"
  [ "$ostatus" = "1" ] && good "1 origin tx ($ORIGIN_CHAIN, chain $ORIGIN_ID)" "success, block $oblock" || fail "1 origin tx" "reverted (status ${ostatus:-unknown})"
  # The first log carrying one of the three origin topics: its emitter, key (topic1) and log index.
  hit="$(printf '%s' "$orec" | py '
import json,sys
want={t.lower() for t in sys.argv[1:]}
for l in json.load(sys.stdin)["logs"]:
    t=[x.lower() for x in l.get("topics",[])]
    if len(t)>=2 and t[0] in want:
        print(l["address"].lower(), t[0], t[1], int(l["logIndex"],16)); break' "$T_SETTLE" "$T_REC" "$T_RB")"
  if [ -z "$hit" ]; then
    fail "  origin event emitted" "no SettlementExecuted / SagaRecovered / SagaRolledBack log in this tx"
  else
    read -r EMITTER OTOPIC OKEY OLOGIDX <<<"$hit"
    good "  origin event emitted" "by $EMITTER, key ${OKEY:0:14}.., log index $OLOGIDX"

    # The emitter must be one of the watch's own origins, for this chain and this topic.
    n="$(strip_cast "$(cast call "$WATCH" 'originCount()(uint256)' --rpc-url "$RPC_LASNA" 2>/dev/null)")"
    listed=0
    if wl_is_uint "$n"; then
      i=0
      while [ "$i" -lt "$n" ] && [ "$i" -lt 8 ]; do
        o="$(cast call "$WATCH" 'originAt(uint256)(uint256,address,uint256,uint8,uint128)' "$i" --rpc-url "$RPC_LASNA" 2>/dev/null)"
        ochain="$(strip_cast "$(printf '%s\n' "$o" | sed -n 1p)")"; oemit="$(printf '%s\n' "$o" | sed -n 2p | tr -d '[:space:]')"; otop="$(strip_cast "$(printf '%s\n' "$o" | sed -n 3p)")"
        if [ "$(lc "$oemit")" = "$EMITTER" ] && int_eq "${ochain:-x}" "$ORIGIN_ID" && int_eq "${otop:-x}" "$OTOPIC"; then listed=1; fi
        i=$((i + 1))
      done
      [ "$listed" = 1 ] && good "  emitter is one of the watch's origins" "$EMITTER on chain $ORIGIN_ID, topic ${OTOPIC:0:12}.." || fail "  emitter is one of the watch's origins" "$EMITTER (chain $ORIGIN_ID, topic ${OTOPIC:0:12}..) is not in watch.originAt(0..$((n - 1)))"
    else
      unv "  emitter is one of the watch's origins" "could not read watch.originCount() on Lasna"
    fi

    # Label from chain state and the recorded deployment, never from the flag.
    notice="$(cast call "$EMITTER" 'NOTICE()(string)' --rpc-url "$ORIGIN_RPC" 2>/dev/null || true)"
    if [ -n "$REAL_ORIGIN" ] && [ "$EMITTER" = "$(lc "$REAL_ORIGIN")" ]; then
      LABEL="REAL ORIGIN ($REAL_KEY recorded in ${REAL_ORIGINS#"$ROOT"/})"
      [ "$MOCK" = 0 ] && good "  ORIGIN" "$LABEL" || fail "  ORIGIN" "--mock was given, but $EMITTER is the recorded real origin $REAL_KEY"
    elif printf '%s' "$notice" | grep -q "MOCK ORIGIN"; then
      LABEL="MOCK EMITTER (WracklineEmitter). Proves the loop and the gate. Does NOT prove a real origin settled or a real saga ended."
      [ "$MOCK" = 1 ] && good "  ORIGIN" "MOCK EMITTER: NOTICE() says $notice" || fail "  ORIGIN" "the emitter is a MOCK (NOTICE() says $notice). Re-run with --mock; never cite it as a real origin"
    else
      LABEL="UNRECOGNISED ORIGIN"
      fail "  ORIGIN" "$EMITTER is neither the recorded real origin ($REAL_KEY=${REAL_ORIGIN:-not recorded} in $REAL_ORIGINS) nor a mock"
    fi
  fi
fi

# 2. Reactive transaction -----------------------------------------------------------------------------------------
rrec="$(cast receipt "$REACTIVE_TX" --rpc-url "$RPC_LASNA" --json 2>/dev/null || true)"
if [ -z "$rrec" ]; then
  unv "2 reactive tx (Lasna)" "no receipt for $REACTIVE_TX (wrong hash, or react() not yet run)"
  note "3 system contract getCallbacks record" "cannot be checked without a reactive tx"
else
  rstatus="$(printf '%s' "$rrec" | py 'import json,sys; print(int(json.load(sys.stdin)["status"],16))')"
  [ "$rstatus" = "1" ] && good "2 reactive tx (Lasna 5318007)" "success" || fail "2 reactive tx" "status ${rstatus:-unknown}"
  # Bind hop 2 to hop 1: the watch's Seen and Requested logs must name this origin tx, emitter, key and log index.
  bind="$(printf '%s' "$rrec" | py '
import json,sys
watch,tseen,treq,otx,emit,key,lidx,chain=[a.lower() for a in sys.argv[1:9]]
seen=req=0; other=0
for l in json.load(sys.stdin)["logs"]:
    if l["address"].lower()!=watch: continue
    t=[x.lower() for x in l.get("topics",[])]; d=l["data"][2:]
    w=[d[i:i+64] for i in range(0,len(d),64)]
    if t and t[0]==tseen and len(t)==4 and len(w)>=2:
        if int(t[2],16)==int(chain) and t[3][-40:]==emit[2:] and int(w[1],16)==int(otx,16): seen+=1
        else: other+=1
    elif t and t[0]==treq and len(t)==4 and len(w)>=3:
        if t[2]==key and int(t[3],16)==int(chain) and int(w[1],16)==int(otx,16) and (lidx=="" or int(w[2],16)==int(lidx)): req+=1
        else: other+=1
print(seen, req, other)' "$WATCH" "$T_SEEN" "$T_REQUESTED" "$ORIGIN_TX" "${EMITTER:-0x}" "${OKEY:-0x}" "${OLOGIDX:-}" "$ORIGIN_ID")"
  read -r nseen nreq nother <<<"${bind:-0 0 0}"
  if [ -z "$EMITTER" ]; then
    unv "  watch saw this origin event" "hop 1 gave no origin log to bind to"
  else
    [ "${nseen:-0}" -gt 0 ] && good "  watch Seen this origin tx" "Seen(chain $ORIGIN_ID, $EMITTER, txHash = origin tx)" || fail "  watch Seen this origin tx" "no Seen log from $WATCH names origin tx $ORIGIN_TX from $EMITTER (other watch logs: ${nother:-0})"
    [ "${nreq:-0}" -gt 0 ] && good "  watch Requested a callback for it" "Requested(key ${OKEY:0:14}.., chain $ORIGIN_ID, origin tx, log index $OLOGIDX)" || fail "  watch Requested a callback for it" "no Requested log from $WATCH for this key, origin tx and log index"
  fi
  callbacks_req="$(printf '%s' "$rrec" | py '
import json,sys
sysaddr=sys.argv[1].lower()
print(sum(1 for l in json.load(sys.stdin)["logs"] if l["address"].lower()==sysaddr and len(l["topics"])==4))' "$SYSTEM")"
  [ "${callbacks_req:-0}" -gt 0 ] && good "  CallbackRequest emitted by system contract" "$callbacks_req request(s)" || fail "  CallbackRequest emitted by system contract" "none: the watch did not request a callback in this tx"

  # 3. The system contract's own record of delivery ---------------------------------------------------------------
  rec="$(cast call "$SYSTEM" 'getCallbacks(uint256)((uint256,address,uint256,uint256,uint256,bytes)[])' "$REACTIVE_TX" --rpc-url "$RPC_LASNA" 2>/dev/null || true)"
  if [ -z "$rec" ] || [ "$rec" = "[]" ]; then
    note "3 system contract getCallbacks record" "empty. NOT used as the delivery proof: it stayed empty for deliveries that hop 4 shows went through the proxy. The docs say empty means 'not recorded yet'. Delivery is proven by the proxy row below."
  else
    good "3 system contract delivery record" "$(printf '%s' "$rec" | head -c 220)"
  fi
fi

# 4. Callback transaction --------------------------------------------------------------------------------------------
# find_log <receipt json> <topic0> [eventId]: the first log from the gate with that topic0 (and, if given, topic2 equal to
# the event id: the Wracklined receipt's eventId). Prints its topics and data words, "|"-separated.
find_log() {
  printf '%s' "$1" | py '
import json,sys
gate=sys.argv[1].lower(); topic=sys.argv[2].lower(); eid=(sys.argv[3] if len(sys.argv)>3 else "").lower()
for l in json.load(sys.stdin)["logs"]:
    t=[x.lower() for x in l.get("topics",[])]
    if l["address"].lower()!=gate or not t or t[0]!=topic: continue
    if eid and (len(t)<3 or t[2]!=eid): continue
    d=l["data"][2:]
    print("|".join(t[1:]+["0x"+d[i:i+64] for i in range(0,len(d),64)])); break' "$GATE" "$2" "${3:-}"
}
# receipt_checks <topic1..3|data words of a Wracklined log> <block> <mode: proof|legacy> [proven event id] [proven key id]
receipt_checks() {
  local cid eid benw tokw amtw oamtw otx delw ben tok amt oamt delivered blk="$2" mode="$3" peid="${4:-}" pkid="${5:-}"
  IFS='|' read -r cid eid benw tokw amtw oamtw otx delw <<<"$1"
  ben="0x${benw: -40}"; tok="0x${tokw: -40}"
  amt="$(py 'import sys; print(int(sys.argv[1],16))' "$amtw" </dev/null)"; oamt="$(py 'import sys; print(int(sys.argv[1],16))' "$oamtw" </dev/null)"
  delivered="$(py 'import sys; print(int(sys.argv[1],16))' "$delw" </dev/null)"
  good "  Wracklined receipt from the gate" "commitment ${cid:0:14}.. event ${eid:0:14}.."
  good "  beneficiary / token / payout" "$ben  token $tok  payout $amt"
  good "  origin amount reported" "$oamt (origin units, NOT the payout)"
  [ "$delivered" = "1" ] && good "  direct delivery" "true: beneficiary was paid in this tx" || fail "  direct delivery" "false: the transfer failed and the payout sits in escrow. Beneficiary must claim()."
  [ "$(lc "$otx")" = "$(lc "$ORIGIN_TX")" ] && good "  receipt names the origin tx we cited" "matches" || fail "  receipt names the origin tx we cited" "receipt says $otx, you cited $ORIGIN_TX"
  if [ "$mode" = proof ]; then
    [ "$(lc "$eid")" = "$(lc "$peid")" ] && good "  release used the proof from hop 4" "same eventId" || fail "  release used the proof from hop 4" "receipt has event $eid, the callback proved $peid"
  fi
  if [ -n "$EMITTER" ]; then
    local want_eid craw csponsor ckey ctopic cid_how=""
    want_eid="$(cast keccak "$(cast abi-encode 'f(uint256,address,uint256,uint256)' "$ORIGIN_ID" "$EMITTER" "$ORIGIN_TX" "$OLOGIDX")")"
    [ "$(lc "$eid")" = "$(lc "$want_eid")" ] && good "  event id is this origin log" "eventIdOf($ORIGIN_ID, emitter, origin tx, log $OLOGIDX)" || fail "  event id is this origin log" "receipt has $eid, origin log gives $want_eid"
    if [ "$mode" = legacy ]; then
      # Pre-audit gate: commitmentIdOf(chain, emitter, key).
      [ "$(lc "$cid")" = "$(lc "$(cast keccak "$(cast abi-encode 'f(uint256,address,bytes32)' "$ORIGIN_ID" "$EMITTER" "$OKEY")")")" ] && cid_how="commitmentIdOf($ORIGIN_ID, emitter, key) (pre-audit gate)"
    else
      # Current gate: commitmentIdOf(chain, emitter, key, sponsor, requiredTopic0), both as the gate recorded them.
      # commitmentOf returns 10 static words: sponsor ... status, createdSeq, keyId (word 8), requiredTopic0 (word 9).
      craw="$(cast call "$GATE" 'commitmentOf(bytes32)' "$cid" --rpc-url "$RPC_BASE_SEPOLIA" 2>/dev/null | tr -d '[:space:]')"
      if [ "${#craw}" -ge 642 ]; then
        csponsor="0x${craw:26:40}"; ckey="0x${craw:514:64}"; ctopic="0x${craw:578:64}"
        [ "$(lc "$cid")" = "$(lc "$(cast keccak "$(cast abi-encode 'f(uint256,address,bytes32,address,uint256)' "$ORIGIN_ID" "$EMITTER" "$OKEY" "$csponsor" "$ctopic")")")" ] \
          && cid_how="commitmentIdOf($ORIGIN_ID, emitter, key, sponsor $csponsor, topic ${ctopic:0:12}..)"
        [ "$(lc "$ckey")" = "$(lc "$pkid")" ] && good "  commitment and proof share the key" "keyId ${ckey:0:14}.." || fail "  commitment and proof share the key" "commitment key $ckey, proof key $pkid"
      else
        unv "  commitment and proof share the key" "could not read commitmentOf($cid) on the gate"
      fi
    fi
    [ -n "$cid_how" ] && good "  commitment id is this origin's key" "$cid_how" || fail "  commitment id is this origin's key" "receipt has $cid, which is not derived from origin chain $ORIGIN_ID, emitter $EMITTER and key $OKEY (with the recorded sponsor and outcome)"
  else
    unv "  commitment and event ids" "hop 1 gave no origin log to bind to"
  fi
  # the payout is a real state change, in the block of the receipt
  local bal pre delta
  bal="$(cast call "$tok" 'balanceOf(address)(uint256)' "$ben" --rpc-url "$RPC_BASE_SEPOLIA" --block "$blk" 2>/dev/null | awk '{print $1}')"
  pre="$(cast call "$tok" 'balanceOf(address)(uint256)' "$ben" --rpc-url "$RPC_BASE_SEPOLIA" --block $((blk-1)) 2>/dev/null | awk '{print $1}')"
  if wl_is_uint "${bal:-}" && wl_is_uint "${pre:-}"; then
    delta="$(py 'import sys; print(int(sys.argv[1])-int(sys.argv[2]))' "$bal" "$pre" </dev/null)"
    [ "$delta" = "$amt" ] && good "  state delta (beneficiary balance)" "+$delta  ($pre -> $bal)  equals the receipt's payout" || fail "  state delta (beneficiary balance)" "delta $delta but the receipt says $amt"
  else unv "  state delta (beneficiary balance)" "could not read historic balances (RPC may not serve archive state)"; fi
}

GATE_MODE=""; PEID=""; PKID=""; dblock=""
drec="$(cast receipt "$DEST_TX" --rpc-url "$RPC_BASE_SEPOLIA" --json 2>/dev/null || true)"
if [ -z "$drec" ]; then
  unv "4 callback tx (Base Sepolia)" "no receipt for $DEST_TX"
else
  dstatus="$(printf '%s' "$drec" | py 'import json,sys; print(int(json.load(sys.stdin)["status"],16))')"
  dblock="$(printf '%s' "$drec" | py 'import json,sys; print(int(json.load(sys.stdin)["blockNumber"],16))')"
  [ "$dstatus" = "1" ] && good "4 callback tx (Base Sepolia 84532)" "success, block $dblock" || fail "4 callback tx" "status ${dstatus:-unknown}"

  # Delivery path: the callback tx must be a call to the callback proxy's deliverCallback, not a direct call.
  dtx="$(cast tx "$DEST_TX" --rpc-url "$RPC_BASE_SEPOLIA" --json 2>/dev/null || true)"
  dinfo="$(printf '%s' "$dtx" | py '
import json,sys
d=json.load(sys.stdin); d=d.get("data",d); d=d[0] if isinstance(d,list) else d
print(d["from"].lower(),d["to"].lower(),d["input"][:10],int(d["gas"],16))')"
  if [ -n "$dinfo" ]; then
    read -r dfrom dto dsel dgas <<<"$dinfo"
    want_sel="$(cast sig 'deliverCallback(uint8,bytes)')"
    if [ "$dto" = "$(lc "$PROXY_DEST")" ] && [ "$dsel" = "$want_sel" ]; then
      good "  delivered through the callback proxy" "to proxy $PROXY_DEST, deliverCallback($want_sel), sent by $dfrom, tx gas limit $dgas"
    else
      fail "  delivered through the callback proxy" "tx went to $dto with selector $dsel, expected the proxy $PROXY_DEST and $want_sel. This was not a network delivery"
    fi
  else
    unv "  delivered through the callback proxy" "could not read the callback transaction"
  fi

  proven="$(find_log "$drec" "$T_PROVEN")"
  legacy="$(find_log "$drec" "$T_WRACKLINED")"
  if [ -n "$proven" ]; then
    GATE_MODE=proof
    # topics: eventId, keyId, topic0; data: originAmount, originTxHash
    IFS='|' read -r PEID PKID ptopic poamt potx <<<"$proven"
    good "  Proven event from the gate" "event ${PEID:0:14}.. key ${PKID:0:14}.. topic0 ${ptopic:0:12}.., origin amount $(py 'import sys; print(int(sys.argv[1],16))' "$poamt" </dev/null)"
    [ "$(lc "$potx")" = "$(lc "$ORIGIN_TX")" ] && good "  proof names the origin tx we cited" "matches" || fail "  proof names the origin tx we cited" "proof says $potx, you cited $ORIGIN_TX"
    if [ -n "$EMITTER" ]; then
      want_eid="$(cast keccak "$(cast abi-encode 'f(uint256,address,uint256,uint256)' "$ORIGIN_ID" "$EMITTER" "$ORIGIN_TX" "$OLOGIDX")")"
      want_kid="$(cast keccak "$(cast abi-encode 'f(uint256,address,bytes32)' "$ORIGIN_ID" "$EMITTER" "$OKEY")")"
      [ "$(lc "$PEID")" = "$(lc "$want_eid")" ] && good "  proof's event id is this origin log" "eventIdOf($ORIGIN_ID, emitter, origin tx, log $OLOGIDX)" || fail "  proof's event id is this origin log" "proof has $PEID, origin log gives $want_eid"
      [ "$(lc "$PKID")" = "$(lc "$want_kid")" ] && good "  proof's key id is this origin's key" "keyIdOf($ORIGIN_ID, emitter, key)" || fail "  proof's key id is this origin's key" "proof has $PKID, origin key gives $want_kid"
      int_eq "$ptopic" "$OTOPIC" && good "  proof's outcome (topic0) is the origin event's" "${OTOPIC:0:12}.." || fail "  proof's outcome (topic0) is the origin event's" "proof has $ptopic, origin log has $OTOPIC"
    else
      unv "  proof's event and key ids" "hop 1 gave no origin log to bind to"
    fi
    routed="$(cast call "$GATE" 'routed(bytes32)(bool)' "$PEID" --rpc-url "$RPC_BASE_SEPOLIA" 2>/dev/null | tr -d '[:space:]')"
    [ "$routed" = true ] && good "  the gate holds the proof now" "routed(eventId) = true" || unv "  the gate holds the proof now" "routed(eventId) read '${routed:-nothing}'"
  elif [ -n "$legacy" ] && [ -z "$RELEASE_TX" ]; then
    GATE_MODE=legacy
    note "  gate version" "PRE-AUDIT GATE (retired contract): this callback paid directly; current gates record a Proven proof and pay in a separate release tx"
    receipt_checks "$legacy" "$dblock" legacy
  else
    dup="$(find_log "$drec" "$(cast keccak 'Duplicate(bytes32)')")"
    if [ -n "$dup" ]; then fail "  Proven event from the gate" "the gate logged Duplicate in this tx: this origin log had already been proven by an earlier callback"
    else fail "  Proven event from the gate" "no Proven log from $GATE in this tx"; fi
  fi
fi

# 5. Release transaction ----------------------------------------------------------------------------------------------
if [ "$GATE_MODE" = legacy ]; then
  :
elif [ -z "$RELEASE_TX" ]; then
  unv "5 release tx (Base Sepolia)" "not given. The callback only records a proof; the payout is a separate release(commitmentId, eventId). Pass --release-tx"
else
  xrec="$(cast receipt "$RELEASE_TX" --rpc-url "$RPC_BASE_SEPOLIA" --json 2>/dev/null || true)"
  if [ -z "$xrec" ]; then
    unv "5 release tx (Base Sepolia)" "no receipt for $RELEASE_TX"
  else
    xstatus="$(printf '%s' "$xrec" | py 'import json,sys; print(int(json.load(sys.stdin)["status"],16))')"
    xblock="$(printf '%s' "$xrec" | py 'import json,sys; print(int(json.load(sys.stdin)["blockNumber"],16))')"
    [ "$xstatus" = "1" ] && good "5 release tx (Base Sepolia 84532)" "success, block $xblock" || fail "5 release tx" "status ${xstatus:-unknown}"
    if wl_is_uint "${dblock:-}" && wl_is_uint "${xblock:-}"; then
      [ "$xblock" -ge "$dblock" ] && good "  release came after the proof" "block $xblock >= callback block $dblock" || fail "  release came after the proof" "release block $xblock is before the callback block $dblock"
    fi
    rec="$( [ -n "$PEID" ] && find_log "$xrec" "$T_WRACKLINED" "$PEID")"
    [ -n "$rec" ] || rec="$(find_log "$xrec" "$T_WRACKLINED")"
    if [ -z "$rec" ]; then
      fail "  Wracklined receipt from the gate" "no Wracklined log from $GATE in this tx"
    elif [ "$GATE_MODE" != proof ]; then
      unv "  Wracklined receipt from the gate" "found, but hop 4 gave no proof to bind it to"
    else
      receipt_checks "$rec" "$xblock" proof "$PEID" "$PKID"
    fi
  fi
fi

# 6. Gate still sound ---------------------------------------------------------------------------------------------
sender="$(cast call "$GATE" '_CALLBACK_SENDER()(address)' --rpc-url "$RPC_BASE_SEPOLIA" 2>/dev/null || true)"
[ "$(lc "$sender")" = "$(lc "$WATCH")" ] && good "6 gate trusts exactly this watch" "$sender" || fail "6 gate trusts exactly this watch" "gate trusts '$sender', watch is $WATCH"
bound="$(cast call "$WATCH" 'gate()(address)' --rpc-url "$RPC_LASNA" 2>/dev/null || true)"
[ "$(lc "$bound")" = "$(lc "$GATE")" ] && good "  watch points at this gate" "$bound" || fail "  watch points at this gate" "watch.gate() is '$bound'"

echo
echo "ORIGIN: $LABEL"
[ "$GATE_MODE" = legacy ] && echo "GATE: PRE-AUDIT (retired). The callback paid directly; this layout is not produced by the current contracts."
case "$LABEL" in MOCK*) echo "NOTE: origin was the MOCK emitter. Do not describe this run as a real settlement or saga." ;; esac
if [ $BAD -eq 0 ]; then echo "RESULT: every hop verified from chain state."; else echo "RESULT: NOT fully verified. Fix every FAIL and UNVERIFIED row before citing this run."; fi
exit $BAD
