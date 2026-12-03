# Runbook: a live end-to-end on Lasna and Base Sepolia

Every step has a check. Do not move on until the check passes. These are the steps that produced the live runs recorded in `docs/EVIDENCE.md` on 2026-12-03, in this order. One
bug surfaced and was fixed on the way (`origins.sh` mis-parsed `forge create` output and left two stray contracts).

## 0. Setup

```bash
# Foundry >= 1.10, bash, python3
git clone --recurse-submodules https://github.com/Jaydearcadian/Wrackline.git && cd Wrackline
forge build && forge test                         # expect all offline tests to pass

# A throwaway key in an encrypted keystore. Never put a private key in a file, a shell history or a chat.
cast wallet new                                   # note the address, and store the key somewhere safe
cast wallet import wrackline --interactive        # paste the key into the prompt

export SEPOLIA_RPC=https://ethereum-sepolia-rpc.publicnode.com
export BASE_SEPOLIA_RPC=https://sepolia.base.org
export LASNA_RPC=https://lasna-rpc.rnk.dev/
export ACCOUNT=wrackline
export ME=$(cast wallet address --account $ACCOUNT)

script/preflight.sh origins                       # CHECK: exit 0
```

## 1. Fund the deployer

| Chain | What | How |
|---|---|---|
| Ethereum Sepolia | ETH | public faucet |
| Base Sepolia | ETH | public faucet |
| Reactive Lasna | REACT | send Sepolia ETH to the Reactive faucet contract `0x9b9BB25f1A81078C544C829c5EB7822d747Cf434` |

**Never send more than 5 ETH to the faucet in one transaction. The excess is lost.** The documented rate is 100 REACT per ETH (5 ETH gives 500 REACT). The watch is funded with 5 REACT at deployment, so you need more than that for deployment gas: 0.1 ETH gives about 10 REACT, which is enough.

```bash
cast send 0x9b9BB25f1A81078C544C829c5EB7822d747Cf434 --value 0.1ether --rpc-url $SEPOLIA_RPC --account $ACCOUNT
cast balance $ME --rpc-url $LASNA_RPC             # CHECK: non-zero within a few minutes
```

## 2. Deploy the origins FIRST (the watch's origins are immutable)

```bash
export PASSWORD_FILE=<keystore password file> CREDITOR=<an address that is not the deployer>
origins/origins.sh deploy-cleara        # Sepolia:      MockERC20 + SettlementAdapterV2
origins/origins.sh deploy-talos         # Base Sepolia: TestUsdc + TalosSagaVault
```

These deploy the owner's Cleara and Talos code **unmodified**, built by `origins/build.sh` with each project's compiler
settings, and read admin, signer, token and owner back from the chain before recording anything. Addresses go to
`origins/deployments/live.env`. Roles: the deployer is Cleara's admin and debtor and Talos' agent, owner and relayer. The
signer is a second keystore that holds no funds and only signs. The creditor must not be the debtor.

For the **mock** origin instead, deploy `script/DeployEmitter.s.sol` on Sepolia and use `ORIGIN_MODE=mock`. Label every
mock run MOCK.

## 3. Deploy the watch on Lasna

```bash
set -a; . origins/deployments/live.env; set +a
export ORIGIN_MODE=real WATCH_FUNDING=3000000000000000000      # 3 REACT: about 170 events at ~0.017 REACT each
forge script script/DeployWatch.s.sol --rpc-url $LASNA_RPC --account $ACCOUNT --broadcast
```

Run it without `--broadcast` first. The simulation lists the three subscribed origins. The watch has no gate yet, so it
counts events as `skippedNoGate`. Record `WATCH` from the output or the `broadcast/` JSON.

## 4. Deploy the gate on Base Sepolia

```bash
export CALLBACK_SENDER=$WATCH RECLAIM_DELAY=3600 GATE_FUNDING=5000000000000000    # 0.005 ETH pays for callbacks
forge script script/DeployGate.s.sol --rpc-url $BASE_SEPOLIA_RPC --account $ACCOUNT --broadcast
```

**`CALLBACK_SENDER` and the proxy are immutable.** Read them back before the next step:
`cast call $GATE '_CALLBACK_SENDER()(address)'` must equal `$WATCH`.

## 5. Bind the gate to the watch (one-shot)

```bash
export WATCH GATE
forge script script/SetGate.s.sol --rpc-url $LASNA_RPC --account $ACCOUNT --broadcast
CLEARA_ADAPTER=... TALOS_VAULT=... WATCH=$WATCH GATE=$GATE script/preflight.sh all    # CHECK: all PASS, debt 0
```

## 6. Commit funds BEFORE the event

```bash
cast send $TALOS_TOKEN "mint(address,uint256)" $ME 10000000 --rpc-url $BASE_SEPOLIA_RPC --account $ACCOUNT
export TOKEN=$TALOS_TOKEN ORIGIN_CHAIN_ID=11155111 ORIGIN_CONTRACT=$CLEARA_ADAPTER BENEFICIARY=<address> AMOUNT=1500000
export KEY=$(cast keccak "wrackline-cleara-live-1")     # origins.sh derives the obligationId the same way from its label
forge script script/Commit.s.sol --rpc-url $BASE_SEPOLIA_RPC --account $ACCOUNT --broadcast
```

The key must equal the origin event's `topic1`: the Cleara `obligationId`, or the Talos `sagaId`. `origins.sh` derives
them as `keccak("wrackline-cleara-<label>")` and `keccak("wrackline-talos-<label>")`.

## 7. Drive a REAL origin event

```bash
origins/origins.sh cleara-settle live-1               # Cleara: authorize (signed), mint, approve, executeSettlement
origins/origins.sh talos-unwind  live-2 recovered     # Talos: initiate, dispatch, forward effect, full unwind
```

## 8. Watch it travel

```bash
cast call $WATCH 'seen()(uint256)' --rpc-url $LASNA_RPC            # 1 after the origin tx
cast call $GATE 'releasedCount()(uint256)' --rpc-url $BASE_SEPOLIA_RPC
```

In the live runs the gate released on the first 15-second poll. Find the Lasna transaction by searching
`eth_getLogs` for the watch address in a recent window. **Base Sepolia produces about 5 blocks per second**, and the public
RPC allows only 200 blocks per query, so one query covers about 40 seconds. Plan to scan several windows. Lasna allows
wide ranges.
The destination transaction is the one carrying the gate's `Wracklined` log.

## 9. Read it back

```bash
script/evidence.sh --origin-tx $ORIGIN_TX --origin-chain sepolia \
  --reactive-tx $REACTIVE_TX --dest-tx $DEST_TX --gate $GATE --watch $WATCH
# CHECK: exit 0. Add --mock only if the origin was the mock emitter.
```

Exit 0 requires every gating row to verify, including "delivered through the callback proxy". The `getCallbacks` row is
informational: it returned empty for live deliveries that were otherwise proven.

## 10. Reclaim path (demonstrates the limit)

```bash
export COMMITMENT_ID=<an unreleased commitment>
# at or after its reclaimAfter:
forge script script/Reclaim.s.sol --rpc-url $BASE_SEPOLIA_RPC --account $ACCOUNT --broadcast
```

## Troubleshooting: callback not arriving

Check in this order. These are the documented causes, most likely first. Do **not** redeploy before step 5 is done,
because `setGate` is one-shot.

1. **Reactive side.** `script/preflight.sh health`: is `seen` 0? Then the subscription is dead (watch in debt, wrong
   emitter address, wrong `topic0`, or the origin event never fired on that chain).
2. **Request recorded?**
   ```bash
   cast call 0x8888888888888888888888888888888888888888 \
     "getCallbacks(uint256)((uint256,address,uint256,uint256,uint256,bytes)[])" $REACTIVE_TX --rpc-url $LASNA_RPC
   ```
   An **empty** array means "not recorded yet", not "failed". Wait, then check again. A populated record carries the
   destination transaction hash and any error data.
3. **Gas.** The request must be at least 100,000. We request 400,000.
4. **Gate in debt.** `cast call 0x476F...3585 "debt(address)(uint256)" $GATE --rpc-url $BASE_SEPOLIA_RPC`. Fund with
   `depositTo(address)` on the proxy, then call `coverDebt()` on the gate.
5. **Recipient has no code.** Wrong gate address or wrong chain. `preflight.sh gate` reports it.
6. **Authorisation.** `NotAuthorized` or `CallbackNotAuthorized` means the gate was deployed with the wrong proxy or the
   wrong watch address. Both are immutable: redeploy the gate, then the watch.
7. **Commitment.** `Unmatched` in the gate's logs means no funded commitment existed when the event arrived. Commit
   first, then emit a new event. The earlier log is consumed.

## Reading the watch counters

| Observation | Meaning |
|---|---|
| `seen` = 0 after an origin event | subscription dead from the start: wrong address or topic, or never funded enough to run once |
| `seen` stops rising while a healthy watch's keeps rising | **the watch is in debt.** Observed live. Read `debt(address)` on the system contract, then `depositTo` |
| `seen` > 0, `requested` = 0 | events arrived and were skipped. Read `skipped*` |
| `skippedUnrecognised` rising | chain, emitter or topic does not match a configured origin |
| `skippedMalformed` rising | the event shape differs from what the decoder expects |
| `skippedDust` rising | amounts below the floor, in the origin's units |
| `skippedNoGate` rising | `SetGate` not run yet |
| `requested` > 0 but no `Wracklined` | request made, not delivered. Work the list above |

## Safety

- Testnet keys only. A throwaway wallet. Never reuse a mainnet key.
- Never commit `.env`, keystores or private keys. `.gitignore` excludes them. Check `git status` before pushing.
- The faucet cap is 5 ETH per transaction. Excess is lost.
