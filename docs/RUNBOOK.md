# Runbook: a live end-to-end on Lasna and Base Sepolia

Every step has a check. Do not move on until the check passes. These are the steps that produced the live runs recorded in `docs/EVIDENCE.md` on 2026-12-03, in this order. One
bug surfaced and was fixed on the way (`origins.sh` mis-parsed `forge create` output and left two stray contracts).

**Since the 2026-12 contract audit fixes** (docs/audit/CONTRACT_CHANGES.md) a release takes one more transaction: the
callback only records a proof (`Proven`), and anyone then sends `release` (step 9). Every Wrackline contract was
redeployed on 2026-12-04 (records in `deployments/*.env`, addresses in `packages/sdk/src/deployments.ts`); the Cleara and
Talos origins were not. The runs in `docs/EVIDENCE.md` were made on the pre-audit deployment, whose callback paid
directly; `script/evidence.sh` still recognises that layout and labels it PRE-AUDIT GATE. The breaker and clearing
stacks are deployed with `script/deploy.sh` (last two sections).

## 0. Setup

```bash
# Foundry >= 1.10, bash >= 3.2 (stock macOS works), python3 (evidence.sh only). Timeouts use GNU timeout, gtimeout or perl.
git clone --recurse-submodules https://github.com/Jaydearcadian/Wrackline.git && cd Wrackline
forge build && forge test                         # expect all offline tests to pass

# A throwaway key in an encrypted keystore. Never put a private key in a file, a shell history or a chat.
cast wallet new                                   # note the address, and store the key somewhere safe
cast wallet import wrackline --interactive        # paste the key into the prompt

export RPC_SEPOLIA=https://ethereum-sepolia-rpc.publicnode.com
export RPC_BASE_SEPOLIA=https://sepolia.base.org
export RPC_LASNA=https://lasna-rpc.rnk.dev/
# The cast commands below use the older names. The scripts accept both, and refuse to run if two names disagree.
export SEPOLIA_RPC=$RPC_SEPOLIA BASE_SEPOLIA_RPC=$RPC_BASE_SEPOLIA LASNA_RPC=$RPC_LASNA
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
# Password files live OUTSIDE the repository with mode 600 (or 400); the scripts refuse anything else.
export PASSWORD_FILE=~/.wrackline/deployer.pass SIGNER_PASSWORD_FILE=~/.wrackline/signer.pass   # chmod 600 both
export CREDITOR=<an address that is not the deployer>   # cleara-settle only
origins/origins.sh deploy-cleara        # Sepolia:      MockERC20 + SettlementAdapterV2
origins/origins.sh deploy-talos         # Base Sepolia: TestUsdc + TalosSagaVault
```

Before anything is signed, each command checks that its RPC reports the right chain id (Sepolia 11155111, Base Sepolia
84532) and, for an existing contract, that it has code there. Only the signing commands unlock a keystore: `status` and
the usage text need no password file.

These deploy the owner's Cleara and Talos code **unmodified**, built by `origins/build.sh` with each project's compiler
settings, and read admin, signer, token and owner back from the chain before recording anything. Addresses go to
`origins/deployments/live.env`. Roles: the deployer is Cleara's admin and debtor and Talos' agent, owner and relayer. The
signer is a second keystore that holds no funds and only signs. The creditor must not be the debtor.

For the **mock** origin instead, deploy `script/DeployEmitter.s.sol` on Sepolia and use `ORIGIN_MODE=mock`, with its
own watch and gate. A mock origin never shares a watch or gate with the real ones: `ORIGIN_MODE` is `real` or `mock`, and
anything else stops `DeployWatch`. Only the emitter's deployer can emit (its `OWNER()`), so drive it from that account.
Label every mock run MOCK.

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
# RECLAIM_DELAY must be at least 600 (the gate's MIN_RECLAIM_DELAY_FLOOR); DeployGate refuses less.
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
export REQUIRED_TOPIC0=0     # 0 = any watched event for the key; see below
forge script script/Commit.s.sol --rpc-url $BASE_SEPOLIA_RPC --account $ACCOUNT --broadcast
export COMMITMENT_ID=<the commitmentId it prints>  KEY_ID=<the keyId it prints>
```

The key must equal the origin event's `topic1`: the Cleara `obligationId`, or the Talos `sagaId`. `origins.sh` derives
them as `keccak("wrackline-cleara-<label>")` and `keccak("wrackline-talos-<label>")`.

The commitment id is bound to the **sponsor** (the account that sends the commit, here `$ACCOUNT`) and to
`REQUIRED_TOPIC0`: `keccak256(abi.encode(chain, origin, key, sponsor, requiredTopic0))`. A Talos saga ends either
recovered or rolled back with the same key, so to pay only on recovery set
`REQUIRED_TOPIC0=$(cast to-dec $(cast keccak 'SagaRecovered(bytes32,address,uint256,string)'))`. A proof recorded before
the commit can never release it: commit first.

## 7. Drive a REAL origin event

```bash
origins/origins.sh cleara-settle live-1               # Cleara: authorize (signed), mint, approve, executeSettlement
origins/origins.sh talos-unwind  live-2 recovered     # Talos: initiate, dispatch, forward effect, full unwind
```

`cleara-settle` computes the EIP-712 authorization digest itself (domain "Cleara Settlement Adapter", version 2, chain
11155111, the adapter address) and requires the adapter's `authorizationDigest()` to return the same value before the
signer key signs it. It also checks the adapter's `authorizationSigner` and `supportedToken`. A mismatch stops the run
with nothing signed. Labels are 1 to 64 characters of `A-Z a-z 0-9 . _ -`.

Each transaction's hash is printed as soon as it is sent. If a receipt does not arrive in `RECEIPT_TIMEOUT` seconds
(default 300) the script exits **3**: the transaction may still mine, so look it up before re-running, because a re-run
sends it again.

## 8. Watch it travel

```bash
cast call $WATCH 'seen()(uint256)' --rpc-url $LASNA_RPC            # 1 after the origin tx
cast call $GATE 'releasedCount()(uint256)' --rpc-url $BASE_SEPOLIA_RPC
```

`releasedCount` stays 0 until step 9: the callback records a proof and moves no money. Find the Lasna transaction by
searching `eth_getLogs` for the watch address in a recent window. **Base Sepolia produces about 5 blocks per second**,
and the public RPC allows only 200 blocks per query, so one query covers about 40 seconds. Plan to scan several windows.
Lasna allows wide ranges.

The callback transaction (`DEST_TX`) is the one carrying the gate's `Proven` log. Its topics are the event id, the key
id and the origin topic0, so filter on the key id from step 6:

```bash
cast logs --address $GATE 'Proven(bytes32,bytes32,uint256,uint256,bytes32)' "" $KEY_ID \
  --from-block <recent block> --rpc-url $BASE_SEPOLIA_RPC      # topic1 of the hit is EVENT_ID, its tx is DEST_TX
```

## 9. Release the payout (anyone may send it)

```bash
export GATE COMMITMENT_ID EVENT_ID=<topic1 of the Proven log>
forge script script/Release.s.sol --rpc-url $BASE_SEPOLIA_RPC --account $ACCOUNT --broadcast
export RELEASE_TX=<its transaction hash>
cast call $GATE 'releasedCount()(uint256)' --rpc-url $BASE_SEPOLIA_RPC        # CHECK: one higher
```

`Release.s.sol` reads the commitment and the proof first and stops if the commitment is not Funded, there is no proof,
or the proof is for another key. The gate itself also refuses a proof for another outcome (`WrongOutcome`), one
recorded before the commit (`ProvenBeforeCommit`) and one below the commitment's minimum (`BelowMinimum`; a later,
larger event for the key can still release it). The SDK's `findProof` + `prepareRelease`, the MCP tool
`wrackline_prepare_release` (`POST /v1/prepare/release`) and the web app's Release page find the proof for you; the gate
also names it directly: `cast call $GATE 'releasingProofOf(bytes32)(bytes32)' $COMMITMENT_ID` (zero if none), and
`cast call $GATE 'proofsOfKey(bytes32)(bytes32[])' $KEY_ID` lists every proof for the key, oldest first. The
`Wracklined` receipt is in the release transaction.

**Once the proof has landed, the sponsor can no longer take the payout back** (audit R-01): while a proof that would
release the commitment is on the gate, `reclaim` reverts `ReleasableByProof(commitmentId, eventId)`, even after
`reclaimAfter`. The race that remains is before the proof lands: from `reclaimAfter` the sponsor can still reclaim a
funded commitment whose origin event happened but whose callback has not arrived yet. Leave at least the delivery
latency between the expected event and `reclaimAfter`.

## 10. Read it back

```bash
script/evidence.sh --origin-tx $ORIGIN_TX --origin-chain sepolia \
  --reactive-tx $REACTIVE_TX --dest-tx $DEST_TX --release-tx $RELEASE_TX --gate $GATE --watch $WATCH
# CHECK: exit 0 and "ORIGIN: REAL ORIGIN". Add --mock only if the origin was the mock emitter.
```

The origin label comes from the chain, not from `--mock`. The emitter of the origin log must be one of the watch's own
origins, and it is labelled REAL only if it equals the real deployment recorded in `origins/deployments/live.env`
(`CLEARA_ADAPTER` or `TALOS_VAULT`; `--real-origins <file>` reads another record). An emitter whose `NOTICE()` says
"MOCK ORIGIN" is labelled MOCK. A `--mock` flag that disagrees with the chain is a FAIL either way. Each hop is bound to
the one before it: the Lasna transaction must hold the watch's `Seen` and `Requested` logs for this origin tx, emitter,
key and log index; the callback's `Proven` must carry the event id and key id derived from them and the origin's
topic0; and the release's `Wracklined` receipt must name that event id, come at or after the callback, and be for a
commitment whose id derives from the origin key and the sponsor and outcome the gate recorded. All three RPCs must
report the expected chain id. Without `--release-tx` the payout rows are UNVERIFIED.

Exit 0 requires every gating row to verify, including "delivered through the callback proxy". The `getCallbacks` row is
informational: it returned empty for live deliveries that were otherwise proven.

## 11. Reclaim path (demonstrates the limit)

```bash
export COMMITMENT_ID=<an unreleased commitment>
cast call $GATE 'releasingProofOf(bytes32)(bytes32)' $COMMITMENT_ID --rpc-url $BASE_SEPOLIA_RPC   # CHECK: zero
# at or after its reclaimAfter:
forge script script/Reclaim.s.sol --rpc-url $BASE_SEPOLIA_RPC --account $ACCOUNT --broadcast
```

Only the sponsor can reclaim, only a Funded commitment, and only when no recorded proof would release it. A non-zero
`releasingProofOf` means `reclaim` reverts `ReleasableByProof`: release it instead (step 9). A proof recorded before
the commit, of another outcome or below the minimum does not block the reclaim. A reclaimed commitment id cannot be
funded again: the same sponsor, key and `REQUIRED_TOPIC0` give the same id, and `commit` reverts `AlreadyCommitted`.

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
7. **Proof landed, nothing paid.** A `Proven` log on the gate means the callback arrived. The payout needs step 9.
   If `release` reverts: `ProvenBeforeCommit` means the commit came after the event (commit first, then emit a new
   event); `WrongOutcome` means the event was not the outcome the commitment requires; `BelowMinimum` means the origin
   reported less than the commitment's minimum; `NotFunded` means it was already released or reclaimed. If the
   sponsor's `reclaim` reverts `ReleasableByProof`, the proof it names releases the commitment: send `release`.
8. **Watch paused.** `active()` false: the watch is unsubscribed and events meanwhile are skipped (`skippedPaused`) and
   not replayed. The owner calls `resume()`.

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
| `skippedPaused` rising | the watch was paused when the node delivered the logs. They are not replayed |
| `requested` > 0 but no `Proven` | request made, not delivered. Work the list above |
| `Proven` but `releasedCount` unchanged | delivered; nobody has released yet (step 9) |

## Breaker and detection stacks

```bash
ACCOUNT=wrackline PASSWORD_FILE=~/.wrackline/deployer.pass script/deploy.sh breaker      # or: detection
```

`UNFREEZE_DELAY` must be 600 to 2,592,000 seconds (default 3600); the script refuses anything else before signing. It
reads back that no ownership or guardian handover is pending and that the watch is active. For `detection`, the demo
`MetricEmitter` is owner-only: the deployer is the only account that can emit, and the script reads its `OWNER()` back.

Handing over is two steps on both contracts: the controller's owner sends `transferOwnership(next)` and `next` sends
`acceptOwnership()` (which also revokes the previous owner's guardian role); a receiver's guardian sends
`setGuardian(next)` and `next` sends `acceptGuardian()`. Nothing changes until the accept step. Check with
`BREAKER_WATCH=<watch> RECEIVER=<receiver> CONTROLLER=<controller> script/preflight.sh breaker`.

## Clearing stack

```bash
ACCOUNT=wrackline PASSWORD_FILE=~/.wrackline/deployer.pass script/deploy.sh clearing
# options: MAX_OBLIGATIONS [16, 1..32]  MAX_PARTICIPANTS [8, 2..8]  MIN_AMOUNT [1]  SETTLEMENT_TIMEOUT [3600, 600..2592000]
```

In order: `ObligationLedger(token, clearer, MAX_OBLIGATIONS, MAX_PARTICIPANTS, MIN_AMOUNT)` on Base Sepolia; the vault's
address predicted from the deployer's next Base Sepolia nonce; `ClearingEngine` on Lasna with that address and the same
`MAX_PARTICIPANTS`; `SettlementVault(proxy, engine, token, ledger, SETTLEMENT_TIMEOUT)` at the predicted address; then
**`ledger.bindVault(vault)`**, one-shot, from the same deployer. The bind is a Base Sepolia transaction, so it comes
after the vault (before it, it would use the predicted nonce). Until it lands every `register` reverts `VaultNotBound`.
The script reads back `ledger.vault()`, `vault.LEDGER()`, `vault.TOKEN() == ledger.TOKEN()`, the settlement timeout
and the engine's `MAX_PARTICIPANTS`. A failed bind leaves the record in `.partial`: `RESUME=1` binds without
redeploying.

Using it:

1. Each participant **deposits first** (`vault.deposit`, after an approve). Registering an obligation locks that amount
   from the debtor's free balance for the epoch, and reverts `InsufficientBalance` if it is short.
2. Debtors `register(creditor, amount)`: amount at least `MIN_AMOUNT`, at most `MAX_PARTICIPANTS` distinct addresses per
   epoch.
3. The clearer closes the epoch (`requestClearing`); anyone may close one that has been open for `SETTLEMENT_TIMEOUT`.
   The engine nets it and requests exactly one settlement, which pays the net and returns every remaining lock. A
   failed epoch (`failed(epoch)` on the engine) gets an empty settlement: nothing moves, every lock returns.
4. If no settlement lands by `closedAt + SETTLEMENT_TIMEOUT` (`unwindableAt(epoch)` on the vault), anyone calls
   `unwind(epoch)` and every lock returns. A settlement arriving later is ignored.

Check with `LEDGER=<ledger> VAULT=<vault> ENGINE=<engine> script/preflight.sh clearing`.

Epoch griefing (audit R-02, open): anyone can fill an epoch's `MAX_PARTICIPANTS` with throwaway accounts registering
`MIN_AMOUNT` each, so honest registrations revert `TooManyParticipants`. It costs the attacker nothing (every lock comes
back) and bills the engine and vault for each epoch. With the default `MIN_AMOUNT` of 1 the stack is open to it; for
anything but a demo, set a large `MIN_AMOUNT` and watch the engine's and vault's funding on the board.

## Safety

- Testnet keys only. A throwaway wallet. Never reuse a mainnet key.
- Never commit `.env`, keystores, password files or private keys. `.gitignore` excludes them (including `*.pass`,
  `*password*` and `secrets/`). Check `git status` before pushing.
- Keep one password file per keystore (`PASSWORD_FILE`, `SIGNER_PASSWORD_FILE`), outside the repository, mode 600.
- The faucet cap is 5 ETH per transaction. Excess is lost.
