# Runbook: a live end-to-end on Lasna and Base Sepolia

Every step has a check. Do not move on until the check passes. **Nothing here has been run live yet.** The commands are
verified to compile and the contracts to deploy on forks, but the first real run is yours, so expect to debug.

## 0. Setup

```bash
# Foundry >= 1.10, bash, python3
git clone --recurse-submodules <repo> && cd wrackline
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

## 2. (Mock origin only) deploy the emitter on Sepolia

```bash
forge script script/DeployEmitter.s.sol --rpc-url $SEPOLIA_RPC --account $ACCOUNT --broadcast
export MOCK_EMITTER=<printed address>
export MOCK_EMITTER_CHAIN_ID=11155111
```

## 3. Deploy the watch on Lasna

```bash
export ORIGIN_MODE=both                           # real | mock | both
forge script script/DeployWatch.s.sol --rpc-url $LASNA_RPC --account $ACCOUNT --broadcast
export WATCH=<printed address>
```

The watch is funded at deployment (`WATCH_FUNDING`, default 5 REACT). It has no gate yet, so it counts events as
`skippedNoGate`.

## 4. Deploy the gate on Base Sepolia

```bash
export CALLBACK_SENDER=$WATCH
forge script script/DeployGate.s.sol --rpc-url $BASE_SEPOLIA_RPC --account $ACCOUNT --broadcast
export GATE=<printed address>
```

**`CALLBACK_SENDER` and the proxy are immutable.** A mistake means redeploying the gate and then the watch.

## 5. Bind the gate to the watch (one-shot)

```bash
forge script script/SetGate.s.sol --rpc-url $LASNA_RPC --account $ACCOUNT --broadcast

script/preflight.sh all                           # CHECK: gate and health sections PASS, debt is 0
```

## 6. Commit funds BEFORE the event

```bash
# Demo token: Talos' open-mint test USDC on Base Sepolia (6 decimals).
cast send 0x6a6097Ef738C67373310Cc3EEBd867B9423750a3 "mint(address,uint256)" $ME 10000000 \
  --rpc-url $BASE_SEPOLIA_RPC --account $ACCOUNT

export KEY=$(cast keccak "wrackline-demo-1")      # any bytes32. The mock event will use the same value
export ORIGIN_CHAIN_ID=11155111
export ORIGIN_CONTRACT=$MOCK_EMITTER              # for a real run: Cleara 0xD9cC...7f6e (Sepolia)
export BENEFICIARY=<an address you can read the balance of>
forge script script/Commit.s.sol --rpc-url $BASE_SEPOLIA_RPC --account $ACCOUNT --broadcast
# CHECK: it prints a commitmentId; the gate now holds 1.50 test USDC
```

## 7. Emit the origin event

```bash
forge script script/EmitMock.s.sol --rpc-url $SEPOLIA_RPC --account $ACCOUNT --broadcast
# note the transaction hash: this is ORIGIN_TX
```

For a **real** origin the event must come from Cleara's debtor or Talos' relayer. You cannot produce it.

## 8. Watch it travel

```bash
script/preflight.sh health                        # seen and requested should each reach 1
cast call $GATE "releasedCount()(uint256)" --rpc-url $BASE_SEPOLIA_RPC
cast balance ... # or: balanceOf(BENEFICIARY) on the demo token
```

Find the Reactive transaction (`REACTIVE_TX`) in Reactscan by searching the origin transaction hash. Find the
destination transaction (`DEST_TX`) in the gate's `Wracklined` log on Basescan.

## 9. Read it back

```bash
script/evidence.sh --origin-tx $ORIGIN_TX --origin-chain sepolia \
  --reactive-tx $REACTIVE_TX --dest-tx $DEST_TX --gate $GATE --watch $WATCH --mock
# CHECK: exit 0. Paste the table into docs/EVIDENCE.md unedited.
```

Drop `--mock` only when the origin was a real Cleara or Talos event.

## 10. Reclaim path (demonstrates the limit)

```bash
export COMMITMENT_ID=<an unreleased commitment>
# after reclaimAfter:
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
| `seen` = 0 after an origin event | subscription dead: debt, wrong address, wrong topic |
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
