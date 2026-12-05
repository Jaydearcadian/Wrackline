#!/usr/bin/env python3
"""Repeated live runs of the release use, recorded as they happen.

  python3 script/campaign.py settle <label>                 one settlement run (commit, settle, prove, release)
  python3 script/campaign.py saga <label> recovered|rolledback   one saga run with two outcome-bound commitments
  python3 script/campaign.py attack-reclaim <label>         commit, settle, wait for the proof AND reclaimAfter, then
                                                            send the sponsor's reclaim on-chain (must revert
                                                            ReleasableByProof), then release

Every step's transaction hash and block time is appended to deployments/campaign.jsonl as soon as it is known, so an
interrupted run loses nothing. Each run ends with script/evidence.sh, whose output is saved under docs/evidence/native/.
Reads go to public RPCs; writes are signed by Foundry keystores (ACCOUNT, BENEFICIARY_ACCOUNT) with PASSWORD_FILE.
Nothing here holds or prints a key. Testnet only.
"""
import json, os, subprocess, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RPC = {"sepolia": os.environ.get("RPC_SEPOLIA", "https://ethereum-sepolia-rpc.publicnode.com"),
       "base": os.environ.get("RPC_BASE_SEPOLIA", "https://sepolia.base.org"),
       "baselogs": "https://base-sepolia-rpc.publicnode.com",
       "lasna": os.environ.get("RPC_LASNA", "https://lasna-rpc.rnk.dev/")}
PW = os.environ["PASSWORD_FILE"]
ACCOUNT = os.environ.get("ACCOUNT", "wrackline")
BEN_ACCOUNT = os.environ.get("BENEFICIARY_ACCOUNT", "wrackline-beneficiary")
CREDITOR = os.environ.get("CREDITOR", "0x2f3c23A2360d136Fb8C06C8133774e54172cd853")
LEDGER = os.path.join(ROOT, "deployments", "campaign.jsonl")
OUT = os.path.join(ROOT, "docs", "evidence", "native")
SAGA_RECOVERED = "0x0f94649b9b4367096beb79b587e2a042b7a0497d63d0a4d0abf04b483b9e04a0"
SAGA_ROLLED_BACK = "0x625b63217b89beb8b9ddf01a63ef73f3febaa093453b1ac64399e340ba6d8796"
PROVEN = "0xa3220ea5fa13b75037d374ea9e6af22e1231ade0684976d772b28db3e04b0123"  # keccak256 of the Proven signature, checked at start


def env_file(path):
    out = {}
    for line in open(os.path.join(ROOT, path)):
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1); out[k] = v
    return out


O = env_file("deployments/origins.env"); R = env_file("deployments/release.env")
GATE, WATCH, DESK, SAGA, TOKEN = R["GATE"], R["WATCH"], O["SETTLEMENT_DESK"], O["SAGA_DESK"], O["BASE_TEST_USD"]


def cast(*args, timeout=120):
    r = subprocess.run(["cast", *args], capture_output=True, text=True, timeout=timeout)
    if r.returncode != 0:
        raise RuntimeError(f"cast {' '.join(a for a in args if not a.startswith('/'))[:160]}: {r.stderr.strip()[:300]}")
    return r.stdout.strip()


def call(chain, to, sig, *args):
    for i in range(5):
        try:
            return cast("call", to, sig, *args, "--rpc-url", RPC[chain]).split(" ")[0]
        except RuntimeError:
            if i == 4: raise
            time.sleep(3)


def send(chain, account, to, sig, *args, gas=None):
    """Send and wait. Returns (hash, status). A reverting call is still broadcast when `gas` is given."""
    extra = ["--gas-limit", str(gas)] if gas else []
    out = cast("send", "--async", to, sig, *args, *extra, "--rpc-url", RPC[chain], "--account", account, "--password-file", PW)
    h = out.split()[-1]
    for _ in range(100):
        try:
            st = cast("receipt", h, "status", "--rpc-url", RPC[chain])
            return h, st in ("1", "0x1", "true", "1 (success)")
        except RuntimeError:
            time.sleep(3)
    raise RuntimeError(f"no receipt for {h}")


def block_time(chain, h):
    rc = json.loads(cast("receipt", h, "--json", "--rpc-url", RPC[chain]))
    rc = rc.get("data", rc) if "blockNumber" not in rc else rc
    b = json.loads(cast("block", str(int(rc["blockNumber"], 16)), "--json", "--rpc-url", RPC[chain]))
    b = b.get("data", b) if "timestamp" not in b else b
    return int(rc["blockNumber"], 16), int(b["timestamp"], 16)


def record(run, step, **kv):
    os.makedirs(os.path.dirname(LEDGER), exist_ok=True)
    row = {"run": run, "step": step, "at": int(time.time()), **kv}
    with open(LEDGER, "a") as f: f.write(json.dumps(row) + "\n")
    print(json.dumps(row), flush=True)


def me():
    return cast("wallet", "address", "--account", ACCOUNT, "--password-file", PW)


def label32(label):
    return cast("format-bytes32-string", label)


def commit(run, origin_chain, origin, key, beneficiary, topic0="0", reclaim_in=900, amount=1_000_000):
    now = int(cast("block", "latest", "--field", "timestamp", "--rpc-url", RPC["base"]))
    params = f"({origin_chain},{origin},{key},{beneficiary},{TOKEN},{amount},0,{now + reclaim_in + 120},{topic0})"
    h, ok = send("base", ACCOUNT, GATE, "commit((uint256,address,bytes32,address,address,uint128,uint128,uint64,uint256))", params)
    cid = call("base", GATE, "commitmentIdOf(uint256,address,bytes32,address,uint256)(bytes32)", str(origin_chain), origin, key, me(), topic0)
    record(run, "commit", tx=h, ok=ok, commitmentId=cid, topic0=topic0, reclaimAfter=now + reclaim_in + 120)
    if not ok: raise RuntimeError("commit failed")
    return cid


def wait_proof(run, cid, t0, limit=420):
    while time.time() - t0 < limit:
        ev = call("base", GATE, "releasingProofOf(bytes32)(bytes32)", cid)
        if int(ev, 16) != 0:
            record(run, "proof-seen", eventId=ev, waitedSeconds=int(time.time() - t0))
            return ev
        time.sleep(4)
    raise RuntimeError("no proof within the limit")


def find_callback(event_id, from_block):
    head = int(cast("block-number", "--rpc-url", RPC["baselogs"]))
    out = cast("logs", "--address", GATE, "--from-block", str(from_block), "--to-block", str(head), PROVEN, event_id, "--json", "--rpc-url", RPC["baselogs"])
    logs = json.loads(out)
    return logs[0]["transactionHash"] if logs else None


def find_reactive(origin_tx):
    head = int(cast("block-number", "--rpc-url", RPC["lasna"]))
    logs = json.loads(cast("logs", "--address", WATCH, "--from-block", str(head - 3000), "--to-block", str(head), "--json", "--rpc-url", RPC["lasna"]))
    want = origin_tx.lower()[2:]
    for l in logs:
        if want in l["data"].lower() or any(want in t.lower() for t in l["topics"]):
            return l["transactionHash"]
    return None


def evidence(run, origin_tx, origin_chain, reactive, dest, release):
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, f"{run}.txt")
    r = subprocess.run([os.path.join(ROOT, "script", "evidence.sh"), "--origin-tx", origin_tx, "--origin-chain", origin_chain,
                        "--reactive-tx", reactive, "--dest-tx", dest, "--release-tx", release, "--gate", GATE, "--watch", WATCH],
                       capture_output=True, text=True, timeout=600)
    open(path, "w").write(r.stdout + r.stderr)
    last = [l for l in r.stdout.splitlines() if l.startswith("ORIGIN:") or l.startswith("RESULT:")]
    record(run, "evidence", exit=r.returncode, file=os.path.relpath(path, ROOT), summary=" ".join(last))
    return r.returncode


def hops(run, origin_chain_name, origin_tx, event_id, commit_block, cid, release_account=BEN_ACCOUNT):
    ob, ot = block_time("sepolia" if origin_chain_name == "sepolia" else "base", origin_tx)
    dest = None
    for _ in range(10):
        dest = find_callback(event_id, commit_block)
        if dest: break
        time.sleep(3)
    db, dt = block_time("base", dest)
    reactive = None
    for _ in range(10):
        reactive = find_reactive(origin_tx)
        if reactive: break
        time.sleep(3)
    record(run, "hops", originTx=origin_tx, originTime=ot, reactiveTx=reactive, callbackTx=dest, callbackTime=dt, latencySeconds=dt - ot)
    h, ok = send("base", release_account, GATE, "release(bytes32,bytes32)", cid, event_id)
    record(run, "release", tx=h, ok=ok, by=release_account)
    return reactive, dest, h


def run_settle(label):
    run = f"settle-{label}"
    key = call("sepolia", DESK, "obligationIdOf(address,bytes32)(bytes32)", me(), label32(label))
    ben = cast("wallet", "address", "--account", BEN_ACCOUNT, "--password-file", PW)
    cid = commit(run, 11155111, DESK, key, ben)
    commit_block = int(cast("block-number", "--rpc-url", RPC["base"])) - 5
    t0 = time.time()
    out = subprocess.run([os.path.join(ROOT, "script", "drive.sh"), "settle", label, "2500000"], capture_output=True, text=True, timeout=900,
                         env={**os.environ, "CREDITOR": CREDITOR, "ACCOUNT": ACCOUNT})
    if out.returncode != 0: raise RuntimeError("settle failed: " + out.stderr[-400:])
    origin_tx = [l.split("=", 1)[1] for l in out.stdout.splitlines() if l.startswith("ORIGIN_TX=")][0]
    record(run, "origin", tx=origin_tx, chain="sepolia", obligationId=key)
    ev = wait_proof(run, cid, t0)
    reactive, dest, rel = hops(run, "sepolia", origin_tx, ev, commit_block, cid)
    # A second release of the same commitment is sent on-chain and must revert (NotFunded: already released).
    h, ok = send("base", BEN_ACCOUNT, GATE, "release(bytes32,bytes32)", cid, ev, gas=150000)
    record(run, "attack-double-release", tx=h, reverted=not ok)
    evidence(run, origin_tx, "sepolia", reactive, dest, rel)


def run_saga(label, outcome):
    run = f"saga-{label}-{outcome}"
    out = subprocess.run([os.path.join(ROOT, "script", "drive.sh"), "saga-open", label, "3000000"], capture_output=True, text=True, timeout=900, env={**os.environ, "ACCOUNT": ACCOUNT})
    if out.returncode != 0: raise RuntimeError("saga-open failed: " + out.stderr[-400:])
    sid = [l.split("=", 1)[1] for l in out.stdout.splitlines() if l.startswith("SAGA_ID=")][0]
    record(run, "saga-open", tx=[l.split("=", 1)[1] for l in out.stdout.splitlines() if l.startswith("OPEN_TX=")][0], sagaId=sid)
    ben = cast("wallet", "address", "--account", BEN_ACCOUNT, "--password-file", PW)
    want = SAGA_RECOVERED if outcome == "recovered" else SAGA_ROLLED_BACK
    other = SAGA_ROLLED_BACK if outcome == "recovered" else SAGA_RECOVERED
    c_ok = commit(run, 84532, SAGA, sid, ben, topic0=str(int(want, 16)))
    c_no = commit(run, 84532, SAGA, sid, ben, topic0=str(int(other, 16)), reclaim_in=600)
    commit_block = int(cast("block-number", "--rpc-url", RPC["base"])) - 5
    t0 = time.time()
    out = subprocess.run([os.path.join(ROOT, "script", "drive.sh"), "saga-end", label, outcome, f"campaign {label}"], capture_output=True, text=True, timeout=900, env={**os.environ, "ACCOUNT": ACCOUNT})
    if out.returncode != 0: raise RuntimeError("saga-end failed: " + out.stderr[-400:])
    origin_tx = [l.split("=", 1)[1] for l in out.stdout.splitlines() if l.startswith("ORIGIN_TX=")][0]
    record(run, "origin", tx=origin_tx, chain="base", sagaId=sid, outcome=outcome)
    ev = wait_proof(run, c_ok, t0)
    reactive, dest, rel = hops(run, "base", origin_tx, ev, commit_block, c_ok)
    # The commitment bound to the other outcome: a release is sent on-chain and must revert (WrongOutcome).
    h, ok = send("base", BEN_ACCOUNT, GATE, "release(bytes32,bytes32)", c_no, ev, gas=150000)
    record(run, "attack-wrong-outcome", tx=h, reverted=not ok, commitmentId=c_no)
    evidence(run, origin_tx, "base", reactive, dest, rel)


def run_attack_reclaim(label):
    run = f"reclaim-after-proof-{label}"
    key = call("sepolia", DESK, "obligationIdOf(address,bytes32)(bytes32)", me(), label32(label))
    ben = cast("wallet", "address", "--account", BEN_ACCOUNT, "--password-file", PW)
    cid = commit(run, 11155111, DESK, key, ben, reclaim_in=600)
    commit_block = int(cast("block-number", "--rpc-url", RPC["base"])) - 5
    t0 = time.time()
    out = subprocess.run([os.path.join(ROOT, "script", "drive.sh"), "settle", label, "1000000"], capture_output=True, text=True, timeout=900, env={**os.environ, "CREDITOR": CREDITOR, "ACCOUNT": ACCOUNT})
    if out.returncode != 0: raise RuntimeError("settle failed: " + out.stderr[-400:])
    origin_tx = [l.split("=", 1)[1] for l in out.stdout.splitlines() if l.startswith("ORIGIN_TX=")][0]
    record(run, "origin", tx=origin_tx, chain="sepolia", obligationId=key)
    ev = wait_proof(run, cid, t0)
    rows = [json.loads(l) for l in open(LEDGER) if l.strip()]
    ra = [r for r in rows if r["run"] == run and r["step"] == "commit"][-1]["reclaimAfter"]
    while int(cast("block", "latest", "--field", "timestamp", "--rpc-url", RPC["base"])) <= ra + 2:
        time.sleep(10)
    h, ok = send("base", ACCOUNT, GATE, "reclaim(bytes32)", cid, gas=150000)
    record(run, "attack-reclaim-after-proof", tx=h, reverted=not ok)
    reactive, dest, rel = hops(run, "sepolia", origin_tx, ev, commit_block, cid)
    evidence(run, origin_tx, "sepolia", reactive, dest, rel)


def resume(run):
    """Finish a run whose proof was already seen: hops, release, the double-release attack (settle runs), evidence."""
    rows = [json.loads(l) for l in open(LEDGER) if l.strip() and json.loads(l)["run"] == run]
    get = lambda step: [r for r in rows if r["step"] == step][-1]
    cid, origin, ev = get("commit")["commitmentId"], get("origin"), get("proof-seen")["eventId"]
    chain = origin["chain"]
    commit_block = block_time("base", get("commit")["tx"])[0] - 2
    reactive, dest, rel = hops(run, chain, origin["tx"], ev, commit_block, cid)
    if run.startswith("settle-"):
        h, ok = send("base", BEN_ACCOUNT, GATE, "release(bytes32,bytes32)", cid, ev, gas=150000)
        record(run, "attack-double-release", tx=h, reverted=not ok)
    evidence(run, origin["tx"], "sepolia" if chain == "sepolia" else "base", reactive, dest, rel)


if __name__ == "__main__":
    assert cast("keccak", "Proven(bytes32,bytes32,uint256,uint256,bytes32)") == PROVEN, "Proven topic changed"
    cmd = sys.argv[1]
    if cmd == "settle": run_settle(sys.argv[2])
    elif cmd == "saga": run_saga(sys.argv[2], sys.argv[3])
    elif cmd == "attack-reclaim": run_attack_reclaim(sys.argv[2])
    elif cmd == "resume": resume(sys.argv[2])
    else: sys.exit(__doc__)
