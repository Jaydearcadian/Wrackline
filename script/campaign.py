#!/usr/bin/env python3
"""Repeated live runs of the release use, recorded as they happen.

  python3 script/campaign.py settle <label>                 one settlement run (commit, settle, prove, release)
  python3 script/campaign.py saga <label> recovered|rolledback   one saga run with two outcome-bound commitments
  python3 script/campaign.py fake-settlement <label>        audit O-01 on-chain: a settlement in a junk token to another
                                                            account must not release; the real one must
  python3 script/campaign.py playground <label>             a visitor trips the public playground breaker; then
  python3 script/campaign.py playground-unfreeze <label>    after 600 s, the visitor unfreezes it and withdraws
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
SEPOLIA_TOKEN = O["SEPOLIA_TEST_USD"]
SETTLEMENT_EXECUTED = "0xba820109"  # topic0 prefix of SettlementExecuted(bytes32,address,address,address,uint256)


def obligation_id(label, creditor=None, token=None):
    """SettlementDesk.obligationIdOf(debtor, creditor, token, label) for the deployer as debtor (audit O-01)."""
    return call("sepolia", DESK, "obligationIdOf(address,address,address,bytes32)(bytes32)", me(), creditor or CREDITOR, token or SEPOLIA_TOKEN, label32(label))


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
    key = obligation_id(label)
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
    key = obligation_id(label)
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


def run_fake_settlement(label):
    """Audit O-01, on-chain. The sponsor commits to "the deployer pays CREDITOR in TestUSD under <label>". The deployer
    first settles the same label in a junk token, paid to another account. The watch proves that event (it is a real
    SettlementExecuted), but it carries another obligation id, so the payout has no releasing proof and a release with
    it reverts. Then the real settlement releases the payout."""
    run = f"fake-settlement-{label}"
    junk = env_file("deployments/junk-token.env")["JUNK_TOKEN"]
    ben = cast("wallet", "address", "--account", BEN_ACCOUNT, "--password-file", PW)
    key = obligation_id(label)
    cid = commit(run, 11155111, DESK, key, ben)
    commit_block = int(cast("block-number", "--rpc-url", RPC["base"])) - 5
    # The fake: junk token, paid to the beneficiary's account instead of CREDITOR.
    fake_key = obligation_id(label, creditor=ben, token=junk)
    send("sepolia", ACCOUNT, junk, "mint(address,uint256)", me(), "2500000")
    send("sepolia", ACCOUNT, junk, "approve(address,uint256)", DESK, "2500000")
    t0 = time.time()
    h, ok = send("sepolia", ACCOUNT, DESK, "settle(bytes32,address,address,uint256)", label32(label), ben, junk, "2500000")
    rc = json.loads(cast("receipt", h, "--json", "--rpc-url", RPC["sepolia"]))
    log = [l for l in rc["logs"] if l["topics"][0].startswith(SETTLEMENT_EXECUTED)][0]
    fake_event = call("base", GATE, "eventIdOf(uint256,address,uint256,uint256)(bytes32)", "11155111", DESK, str(int(h, 16)), str(int(log["logIndex"], 16)))
    record(run, "fake-origin", tx=h, ok=ok, chain="sepolia", token=junk, creditor=ben, obligationId=fake_key, committedKey=key, eventId=fake_event)
    # Wait until the gate has recorded the fake event's proof: delivery happened, so a refusal below is the id's doing.
    seen = None
    while time.time() - t0 < 300:
        p = cast("call", GATE, "proofOf(bytes32)((bytes32,uint256,uint128,uint64,bytes32))", fake_event, "--rpc-url", RPC["base"])
        if not p.startswith("(0x" + "0" * 64):
            seen = int(time.time() - t0); break
        time.sleep(4)
    record(run, "fake-proof-recorded", waitedSeconds=seen, proof=p[:200], releasingProofOfCommitment=call("base", GATE, "releasingProofOf(bytes32)(bytes32)", cid))
    h2, ok2 = send("base", BEN_ACCOUNT, GATE, "release(bytes32,bytes32)", cid, fake_event, gas=150000)
    record(run, "attack-release-with-fake-settlement", tx=h2, reverted=not ok2)
    # The real settlement: to CREDITOR, in TestUSD.
    t1 = time.time()
    out = subprocess.run([os.path.join(ROOT, "script", "drive.sh"), "settle", label, "2500000"], capture_output=True, text=True, timeout=900,
                         env={**os.environ, "CREDITOR": CREDITOR, "ACCOUNT": ACCOUNT})
    if out.returncode != 0: raise RuntimeError("settle failed: " + out.stderr[-400:])
    origin_tx = [l.split("=", 1)[1] for l in out.stdout.splitlines() if l.startswith("ORIGIN_TX=")][0]
    record(run, "origin", tx=origin_tx, chain="sepolia", obligationId=key)
    ev = wait_proof(run, cid, t1)
    reactive, dest, rel = hops(run, "sepolia", origin_tx, ev, commit_block, cid)
    evidence(run, origin_tx, "sepolia", reactive, dest, rel)


def run_playground(label):
    """The public playground breaker, from a visitor's account (not the deployer): faucet tUSD, deposit to the playground
    vault, trip through PlaygroundTripper (no guardian role needed), see the freeze land on Base, try to withdraw (must
    revert Frozen), try a second trip inside the cooldown (must revert CoolingDown), then request the unfreeze. The
    unfreeze itself is `playground-unfreeze` after the 600 s timelock."""
    run = f"playground-{label}"
    P = env_stack("playground")
    vis = BEN_ACCOUNT
    va = cast("wallet", "address", "--account", vis, "--password-file", PW)
    send("base", vis, TOKEN, "mint(address,uint256)", va, "2000000")
    send("base", vis, TOKEN, "approve(address,uint256)", P["VAULT"], "2000000")
    hd, okd = send("base", vis, P["VAULT"], "deposit(uint256)", "2000000")
    record(run, "visitor-deposit", tx=hd, ok=okd, by=va, amount=2000000)
    base_from = int(cast("block-number", "--rpc-url", RPC["base"])) - 2
    t0 = time.time()
    h, ok = send("sepolia", vis, P["TRIPPER"], "trip(string)", f"visitor {label} tries the breaker")
    ob, ot = block_time("sepolia", h)
    record(run, "origin", tx=h, ok=ok, chain="sepolia", by=va)
    h2, ok2 = send("sepolia", vis, P["TRIPPER"], "trip(string)", "again", gas=120000)
    record(run, "attack-trip-inside-cooldown", tx=h2, reverted=not ok2)
    wait_frozen(run, P["RECEIVER"], P["SCOPE"], t0)
    fx = None
    for _ in range(10):
        fx = freeze_tx(P["RECEIVER"], base_from)
        if fx: break
        time.sleep(3)
    fb, ft = block_time("base", fx)
    record(run, "hops", originTx=h, originTime=ot, callbackTx=fx, callbackTime=ft, latencySeconds=ft - ot)
    h3, ok3 = send("base", vis, P["VAULT"], "withdraw(uint256)", "1", gas=120000)
    record(run, "attack-withdraw-while-frozen", tx=h3, reverted=not ok3)
    h4, ok4 = send("base", vis, P["PLAYGROUND_GUARDIAN"], "requestUnfreeze()")
    record(run, "request-unfreeze", tx=h4, ok=ok4, by=va)


def run_playground_unfreeze(label):
    run = f"playground-{label}"
    P = env_stack("playground")
    h, ok = send("base", BEN_ACCOUNT, P["PLAYGROUND_GUARDIAN"], "executeUnfreeze()", gas=150000)
    record(run, "execute-unfreeze", tx=h, ok=ok, frozenAfter=call("base", P["RECEIVER"], "isFrozen(bytes32)(bool)", P["SCOPE"]))
    h2, ok2 = send("base", BEN_ACCOUNT, P["VAULT"], "withdraw(uint256)", "1000000")
    record(run, "withdraw-after-unfreeze", tx=h2, ok=ok2)


def env_stack(name):
    return env_file(f"deployments/{name}.env")


def wait_frozen(run, receiver, scope, t0, limit=300):
    while time.time() - t0 < limit:
        if call("base", receiver, "isFrozen(bytes32)(bool)", scope) == "true":
            record(run, "frozen-seen", waitedSeconds=int(time.time() - t0))
            return True
        time.sleep(3)
    raise RuntimeError("no freeze within the limit")


def freeze_tx(receiver, from_block):
    """The callback tx on Base Sepolia that froze the scope: the receiver's first log after `from_block`."""
    head = int(cast("block-number", "--rpc-url", RPC["baselogs"]))
    logs = json.loads(cast("logs", "--address", receiver, "--from-block", str(from_block), "--to-block", str(head), "--json", "--rpc-url", RPC["baselogs"]))
    return logs[0]["transactionHash"] if logs else None


def run_breaker(label):
    """A guardian decision on Sepolia freezes the vault's scope on Base Sepolia. A non-guardian's trip is sent on-chain
    first and must revert. Unfreezing is a separate, timelocked step (`unfreeze`)."""
    run = f"breaker-{label}"
    S = env_stack("breaker")
    ben = BEN_ACCOUNT
    h, ok = send("sepolia", ben, S["CONTROLLER"], "trip(bytes32,string)", S["SCOPE"], f"not a guardian ({label})", gas=120000)
    record(run, "attack-trip-by-non-guardian", tx=h, reverted=not ok)
    # A real deposit first, so the withdrawal refused while frozen is refused by the freeze, not by an empty balance.
    send("base", ACCOUNT, TOKEN, "mint(address,uint256)", me(), "2000000")
    send("base", ACCOUNT, TOKEN, "approve(address,uint256)", S["VAULT"], "2000000")
    hd, _ = send("base", ACCOUNT, S["VAULT"], "deposit(uint256)", "2000000")
    record(run, "deposit", tx=hd, amount=2000000)
    base_from = int(cast("block-number", "--rpc-url", RPC["base"])) - 2
    t0 = time.time()
    h, ok = send("sepolia", ACCOUNT, S["CONTROLLER"], "trip(bytes32,string)", S["SCOPE"], f"campaign {label}: guardian decision")
    ob, ot = block_time("sepolia", h)
    record(run, "origin", tx=h, ok=ok, chain="sepolia")
    wait_frozen(run, S["RECEIVER"], S["SCOPE"], t0)
    fx = None
    for _ in range(10):
        fx = freeze_tx(S["RECEIVER"], base_from)
        if fx: break
        time.sleep(3)
    fb, ft = block_time("base", fx)
    record(run, "hops", originTx=h, originTime=ot, callbackTx=fx, callbackTime=ft, latencySeconds=ft - ot)
    v = S["VAULT"]
    h2, ok2 = send("base", ACCOUNT, v, "withdraw(uint256)", "1", gas=120000)
    record(run, "attack-withdraw-while-frozen", tx=h2, reverted=not ok2)
    h3, ok3 = send("base", ACCOUNT, S["RECEIVER"], "requestUnfreeze(bytes32)", S["SCOPE"])
    record(run, "request-unfreeze", tx=h3, ok=ok3)


def run_unfreeze(label, stack="breaker"):
    run = f"{stack}-{label}"
    S = env_stack(stack)
    h, ok = send("base", ACCOUNT, S["RECEIVER"], "executeUnfreeze(bytes32)", S["SCOPE"], gas=150000)
    record(run, "execute-unfreeze", tx=h, ok=ok, frozenAfter=call("base", S["RECEIVER"], "isFrozen(bytes32)(bool)", S["SCOPE"]))


def run_detection(label, amount):
    """A metric event over the per-event cap on Sepolia trips the detector on Lasna, which freezes the vault on Base
    Sepolia. A non-owner's metric event is sent first and must revert (the demo emitter is owner-only)."""
    run = f"detection-{label}"
    S = env_stack("detection")
    h, ok = send("sepolia", BEN_ACCOUNT, S["METRIC_EMITTER"], "emitWithdrawal(address,uint256)", me(), str(amount), gas=100000)
    record(run, "attack-metric-by-non-owner", tx=h, reverted=not ok)
    if call("lasna", S["WATCH"], "latched()(bool)") == "true":
        h, ok = send("lasna", ACCOUNT, S["WATCH"], "rearm()")
        record(run, "rearm", tx=h, ok=ok)
    base_from = int(cast("block-number", "--rpc-url", RPC["base"])) - 2
    t0 = time.time()
    h, ok = send("sepolia", ACCOUNT, S["METRIC_EMITTER"], "emitWithdrawal(address,uint256)", me(), str(amount))
    ob, ot = block_time("sepolia", h)
    record(run, "origin", tx=h, ok=ok, chain="sepolia", amount=amount)
    already = call("base", S["RECEIVER"], "isFrozen(bytes32)(bool)", S["SCOPE"]) == "true"
    for _ in range(100):
        if call("lasna", S["WATCH"], "latched()(bool)") == "true": break
        time.sleep(3)
    record(run, "latched-seen", waitedSeconds=int(time.time() - t0), vaultWasFrozen=already)
    fx = None
    for _ in range(40):
        fx = freeze_tx(S["RECEIVER"], base_from)
        if fx: break
        time.sleep(3)
    if fx:
        fb, ft = block_time("base", fx)
        record(run, "hops", originTx=h, originTime=ot, callbackTx=fx, callbackTime=ft, latencySeconds=ft - ot)


PARTIES = {"A": ACCOUNT, "B": "wrackline-creditor", "C": "wrackline-beneficiary"}


def addr_of(account):
    return cast("wallet", "address", "--account", account, "--password-file", PW)


def run_clearing(label, debts):
    """One clearing epoch. `debts` is "A>B:100,B>C:80,..." in whole tUSD. Each debtor deposits, then registers (its
    amount is locked); the clearer closes the epoch; the engine on Lasna nets it; the vault settles only the net.
    Two registrations that must revert are sent on-chain first: one from an address with no deposit, one too large."""
    run = f"clearing-{label}"
    S = env_stack("clearing")
    ledger, vault, engine = S["LEDGER"], S["VAULT"], S["ENGINE"]
    epoch = call("base", ledger, "epoch()(uint256)")
    record(run, "epoch", epoch=epoch, debts=debts)
    h, ok = send("base", "wrackline-creditor", ledger, "register(address,uint256)", addr_of(ACCOUNT), "1000000", gas=200000) \
        if call("base", vault, "balanceOf(address)(uint256)", addr_of("wrackline-creditor")) == "0" else (None, True)
    if h: record(run, "attack-register-without-deposit", tx=h, reverted=not ok)
    h, ok = send("base", ACCOUNT, ledger, "register(address,uint256)", addr_of("wrackline-creditor"), str(2**200), gas=200000)
    record(run, "attack-register-oversized", tx=h, reverted=not ok)
    plan = [(d.split(">")[0], d.split(">")[1].split(":")[0], int(d.split(":")[1]) * 10**6) for d in debts.split(",")]
    for debtor, creditor, amount in plan:
        acct = PARTIES[debtor]
        send("base", ACCOUNT, TOKEN, "mint(address,uint256)", addr_of(acct), str(amount))
        send("base", acct, TOKEN, "approve(address,uint256)", vault, str(amount))
        h1, _ = send("base", acct, vault, "deposit(uint256)", str(amount))
        h2, ok2 = send("base", acct, ledger, "register(address,uint256)", addr_of(PARTIES[creditor]), str(amount))
        record(run, "register", debtor=debtor, creditor=creditor, amount=amount, depositTx=h1, registerTx=h2, ok=ok2,
               locked=call("base", vault, "lockedOf(uint256,address)(uint256)", epoch, addr_of(acct)))
    free_before = {p: int(call("base", vault, "balanceOf(address)(uint256)", addr_of(a))) for p, a in PARTIES.items()}
    t0 = time.time()
    h, ok = send("base", ACCOUNT, ledger, "requestClearing()")
    ob, ot = block_time("base", h)
    record(run, "close", tx=h, ok=ok, epoch=epoch)
    while time.time() - t0 < 400:
        if call("base", vault, "settled(uint256)(bool)", epoch) == "true": break
        time.sleep(4)
    head = int(cast("block-number", "--rpc-url", RPC["baselogs"]))
    st = cast("keccak", "Settled(uint256,uint256,uint256)")
    logs = json.loads(cast("logs", "--address", vault, "--from-block", str(ob), "--to-block", str(head), st, "--json", "--rpc-url", RPC["baselogs"]))
    sx = logs[0]["transactionHash"] if logs else None
    sb, stime = block_time("base", sx) if sx else (0, 0)
    free_after = {p: int(call("base", vault, "balanceOf(address)(uint256)", addr_of(a))) for p, a in PARTIES.items()}
    gross = sum(a for _, _, a in plan)
    record(run, "settled", settleTx=sx, latencySeconds=stime - ot, gross=gross, freeBefore=free_before, freeAfter=free_after,
           cleared=call("lasna", engine, "cleared(uint256)(bool)", epoch), failed=call("lasna", engine, "failed(uint256)(bool)", epoch),
           lockedAfter={p: call("base", vault, "lockedOf(uint256,address)(uint256)", epoch, addr_of(a)) for p, a in PARTIES.items()})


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
    elif cmd == "breaker": run_breaker(sys.argv[2])
    elif cmd == "unfreeze": run_unfreeze(sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else "breaker")
    elif cmd == "detection": run_detection(sys.argv[2], int(sys.argv[3]))
    elif cmd == "clearing": run_clearing(sys.argv[2], sys.argv[3])
    elif cmd == "fake-settlement": run_fake_settlement(sys.argv[2])
    elif cmd == "playground": run_playground(sys.argv[2])
    elif cmd == "playground-unfreeze": run_playground_unfreeze(sys.argv[2])
    else: sys.exit(__doc__)
