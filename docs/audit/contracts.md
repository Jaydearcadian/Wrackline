> Internal review report, 2026-12-04. Consolidated status: [../AUDIT.md](../AUDIT.md). Paths under `.tools/` refer to the reviewer's local scratch workspace and are not in the repository.

# Wrackline smart-contract audit

- **Repository:** `wt-dev` (git worktree, branch `devtools-webapp`)
- **Scope:** `src/WracklineGate.sol`, `src/WracklineWatch.sol`, `src/libraries/*`, `src/interfaces/*`, `src/breaker/*` (GuardianController, BreakerWatch, BreakerReceiver, Guardable, FreezableVault, DetectionWatch, BreakerEvents, IBreakerReceiver), `src/clearing/*` (ClearingMath, ObligationLedger, ClearingEngine, SettlementVault, ISettlementVault), `src/harness/*`.
- **Out of scope:** `origins/vendor`, `lib/`. The base contracts in `lib/reactive-lib-omni` (AbstractCallback, AbstractPayer, AbstractReactive) were read so their guards could be checked, but they were not audited.
- **Method:** I read every in-scope contract, the docs (SPEC, BREAKER, CLEARING_DESIGN, ORIGINS, DEVIATIONS), the deploy scripts (`script/Config.sol`, `script/deploy.sh`, `DeployWatch/DeployGate`) and the existing tests. I triaged the Slither run, wrote PoCs in Foundry, and checked the Reactive Network fee and gas documentation ([Economy & System Interactions](https://dev.reactive.network/economy): the gas cap for a reactive transaction is 900,000, and the proxy deducts its own overhead from the callback gas limit).
- **PoC tests:** `test/audit_poc/ClearingAuditPoC.t.sol`, `test/audit_poc/GateAuditPoC.t.sol`, `test/audit_poc/BreakerAuditPoC.t.sol`. There are 17 tests and all pass. A finding test passes when the issue **is present**. A `test_refuted_*` test passes when a suspected issue **is absent**. Full suite after adding them: 172 passed, 0 failed, 20 skipped (the fork tests).
- **No file under `src/`, `script/`, `packages/`, `apps/` or `docs/` was modified.**

Line numbers refer to the files as they are in the worktree now.

## Summary

| ID | Severity | Title | Location | PoC |
|---|---|---|---|---|
| C-01 | **Critical** | An unchecked `uint256 -> int256` cast in netting lets anyone forge a debt and steal any vault depositor's balance. Amounts of 2^255 or more brick the epoch | `ClearingMath.sol:53-54`, `ObligationLedger.sol:41-49` | Confirmed |
| C-03 | **High** | A throwaway "IOU" debt nets away a real debt, so any debtor can escape what it owes at no cost | `ClearingMath.sol` + `SettlementVault.sol:75-106` + `ObligationLedger.sol:41` | Confirmed |
| C-02 | **Medium** | The participant cap is not enforced by the ledger, so `react()` reverts with `TooManyParticipants` and the epoch can never clear. The epoch can also be filled with spam | `ClearingMath.sol:42,48`, `ClearingEngine.sol:112`, `ObligationLedger.sol:46` | Confirmed |
| C-04 | **Medium** | A redelivered `ObligationRegistered` log is counted twice, the epoch clears on the wrong set, and the genuine obligation is dropped | `ClearingEngine.sol:75-85,100-109` | Confirmed |
| C-05 | **Medium** | Commitment keys can be squatted. One global commitment per key, never reusable, means anyone can front-run and permanently block the real sponsor | `WracklineGate.sol:186-188,311-317` | Confirmed |
| C-06 | Low | The permissionless mock emitter shares a watch and gate with the real origins, so anyone can drain REACT/ETH and halt real releases | `WracklineEmitter.sol:35`, `script/Config.sol:83-103` | Not written (mechanics are trivial) |
| C-07 | Low | DetectionWatch overflows `uint64` on `windowStart + windowSeconds`, so `react()` reverts on every event and the detector cannot trip | `DetectionWatch.sol:148`, constructor `:96-100` | Confirmed |
| C-08 | Low | Balance-delta `deposit` has no reentrancy guard. A token with transfer hooks (ERC-777 style) gets credited twice, draining other depositors | `SettlementVault.sol:55-62`, `FreezableVault.sol:35-42` | Confirmed (with a hook token) |
| C-09 | Low | DetectionWatch can be tripped by anyone who can move the metric, and the latch then blinds it | `DetectionWatch.sol:131-185` | Not written (by inspection) |
| C-10 | Low | `GuardianController.transferOwnership` leaves the old owner as a guardian. Ownership transfer is single-step | `GuardianController.sol:38,68-72` | Confirmed |
| C-11 | Informational | A failed settlement callback can never be retried. The engine marks the epoch cleared before requesting. Gas headroom measured | `ClearingEngine.sol:109-130` | Gas measured |
| C-12 | Informational | Net payers can withdraw before settlement lands. No collateral is locked, so clearing is voluntary | `SettlementVault.sol:64-70` | By inspection |
| C-13 | Informational | A commitment cannot say which saga outcome releases it: both `SagaRecovered` and `SagaRolledBack` release the same key | `WracklineGate.sol:311-317`, `script/Config.sol:61-70` | By inspection |
| C-14 | Informational | The reclaim-vs-release race at `reclaimAfter` is inherent. `MIN_RECLAIM_DELAY` and `UNFREEZE_DELAY` accept 0 | `WracklineGate.sol:158,227`, `BreakerReceiver.sol:74` | By inspection |
| C-15 | Informational | Docs claim guarantees the code does not provide | DetectionWatch, CLEARING_DESIGN, WracklineWatch | By inspection |
| C-16 | Informational | Token-compatibility, configuration and robustness nits | various | By inspection |

No issue was found in the release path's callback authentication, replay protection, or commitment and event id derivation (see "Checked and found sound").

---

## Findings

### C-01 — Critical — Forged debt through `int256` wrap: theft of vault deposits, and an epoch-bricking overflow

**Location:** `src/clearing/ClearingMath.sol:53-54`. The amount is unbounded in `src/clearing/ObligationLedger.sol:41-49` and accepted as-is by `src/clearing/ClearingEngine.sol:82-83`.

```solidity
tmpNet[di] -= int256(o.amount);
tmpNet[ci] += int256(o.amount);
```

**Description.** Casting `uint256` to `int256` in Solidity 0.8 does not revert. It reinterprets the bits. Any `amount >= 2^255` becomes negative, and `2^256 - X` becomes exactly `-X`. `ObligationLedger.register` accepts any non-zero `uint256`. The engine stores it as-is, so a debtor who registers "I owe the victim `2^256 - X`" is netted as "the victim owes me `X`". This breaks the design's central claim (CLEARING_DESIGN decision 3: "nobody can create a debt against someone else").

**Exploit.** Shown in `test_C01_forgedDebtViaInt256WrapStealsVictimDeposit`:
1. Victim A has 500,000 deposited in `SettlementVault`. Attacker M has deposited nothing.
2. M calls `ledger.register(A, type(uint256).max - 400_000 + 1)`.
3. The clearer closes the epoch. The engine nets A = -400,000 and M = +400,000, then requests `applyNetting(from=[A], to=[M], amount=[400000])`.
4. The vault debits A's balance and credits M. M calls `withdraw(400_000)` and leaves with A's tokens.

Any depositor can be drained up to their full vault balance, in one epoch, by anyone.

**Second effect (DoS).** Shown in the C-01 PoC in `test/audit_poc/ClearingAuditPoC.t.sol` (`test_C01_hugeAmountMakesReactRevert…`). An amount of exactly `2^255` casts to `type(int256).min`, and `0 - min` overflows. Several large amounts whose sum passes `int256.max` overflow the same way. Checked arithmetic reverts inside `react()`. The revert rolls back `cleared[epoch] = true`, but no further log for that epoch ever arrives, so the epoch can never clear. This contradicts invariant 7 ("react() never reverts, for any input") and bills the engine.

**Fix.**
- Bound the amount at the source: in `ObligationLedger.register`, add `if (amount > type(uint128).max) revert AmountTooLarge();`. At most `MAX_OBLIGATIONS_PER_EPOCH` uint128 values sum far below `int256.max`.
- Use defence in depth in the engine, which must not trust the payload and must not revert. In `ClearingEngine.react`, after decoding: `if (amount == 0 || amount > type(uint128).max) { emit Rejected(epoch, seq); return; }`. Note that dropping an obligation changes the count. Either count the rejected obligation toward `have`, or, better, have the ledger enforce the bound so the engine never sees one.
- In `ClearingMath`, use a checked cast: `if (o.amount > uint256(type(int256).max)) revert AmountTooLarge(); int256 a = int256(o.amount);`.
- Run the clearing math through a `try this.computePayments(...)` external self-call in `_tryClear`, so any unexpected revert marks the epoch `failed` and emits an event instead of reverting `react()`.

---

### C-03 — High — A worthless sockpuppet IOU discharges a real debt

**Location:** the design as implemented across `ObligationLedger.register` (`ObligationLedger.sol:41`, permissionless and unfunded), `ClearingMath.clear`, and `SettlementVault.applyNetting` (`SettlementVault.sol:75-106`, shortfall instead of failure).

**Description.** Multilateral netting replaces counterparties. The ledger lets anyone register a debt with no collateral, and the vault settles each net payment independently, recording a shortfall when the payer is empty. Together these let a debtor offset a real debt against a fake receivable owed by a throwaway address. The creditor's claim moves from the solvent debtor to an empty address. CLEARING_DESIGN decision 3 says "a fake debt only ever hurts the person who made it". That is false: the fake debt here hurts a third party.

**Exploit.** Shown in `test_C03_sockpuppetIouDischargesRealDebt`:
1. B owes C 100 (`B.register(C, 100)`). B has 500,000 deposited.
2. B creates a fresh address S, which deposits nothing, and has it call `register(B, 100)`, meaning "S owes B 100".
3. Net positions: B = 0, C = +100, S = -100. The only payment is S -> C 100. S's balance is 0, so the vault records `shortfall[0][S][C] = 100` and moves nothing.
4. No claim remains against B. B withdraws everything. C holds a claim against an address that will never fund.

The cost is gas for one registration. Every creditor of every participant is exposed.

**Fix.** Make every obligation collateralised before it can be netted. Two code-level options:
- **Lock at registration (recommended; the ledger and vault are on the same chain).** Move registration into the vault, or give the ledger a hook into it: `register(creditor, amount)` moves `amount` from `balanceOf[msg.sender]` to `locked[msg.sender][epoch]` and reverts if the balance is short. A net payer's net is at most their gross debts, which are at most their locked funds, so `applyNetting` can never short. After settlement, unlock `locked - netPaid`. Shortfalls then cannot occur, and `coverShortfall` can be removed.
- **All-or-nothing settlement.** In `applyNetting`, pre-check every `balanceOf[from[i]] >= amount[i]`. If any payer is short, move nothing, set `failed[epoch] = true` and emit `EpochFailed`. The engine (or a local fallback) then re-nets without the defaulters' obligations. This is weaker: the gross obligations still need a settlement path.

---

### C-02 — Medium — The participant cap is enforced only inside `react()` (revert, epoch bricked), and epochs can be filled with spam

**Location:** `ClearingMath.sol:42,48` (revert `TooManyParticipants`), reached from `ClearingEngine._tryClear` (`ClearingEngine.sol:112`) inside `react()`. The ledger caps only the obligation count (`ObligationLedger.sol:46`).

**Description.** CLEARING_DESIGN decision 8 says the 8-participant cap is "enforced by the ledger". It is not. The ledger counts obligations, not distinct parties, and a debtor can name any creditor address. An epoch with more than `MAX_PARTICIPANTS` distinct addresses makes `ClearingMath.clear` revert inside `react()`. The revert is billed, the epoch is never marked cleared, and no further log for it arrives, so the honest obligations in that epoch never settle. Separately, `MAX_OBLIGATIONS_PER_EPOCH` (default 16) is first-come and global, so one address can fill it and make every honest `register` revert with `EpochFull` until the clearer closes the epoch.

**Exploit.**
- `test_C02_participantCapOverflowRevertsReactAndBricksEpoch`: honest A->B and B->C, then the attacker registers six 1-wei debts to fresh addresses (10 participants against a cap of 8). `react(close)` reverts and `cleared(0)` stays false.
- `test_C02_epochCanBeFilledBySpam`: 16 attacker registrations, after which A's registration reverts with `EpochFull`.

No deposits are lost, because vault balances remain withdrawable, but the clearing service can be denied to everyone at the cost of a few transactions per epoch.

**Fix.**
- Enforce the cap in the ledger: `mapping(uint256 => mapping(address => bool)) isParticipant; mapping(uint256 => uint256) participantCount;`. In `register`, add the debtor and the creditor if they are new and `revert TooManyParticipants()` if `participantCount[epoch] > MAX_PARTICIPANTS`. Pass `MAX_PARTICIPANTS` to the ledger constructor and check that it matches the engine's at deploy time.
- Make the engine fail gracefully: wrap the clear in `try this.computePayments(...)`, and on failure set `failed[epoch]` and emit an event (see C-01).
- Against spam: restrict registration to an allow-list of participants, require a per-registration bond or a locked deposit (this falls out of the C-03 fix), or cap obligations per debtor per epoch.

---

### C-04 — Medium — Redelivered obligation logs are double-counted, and the genuine late log is dropped

**Location:** `ClearingEngine.sol:75-85` (pushes every `ObligationRegistered` without checking `seq`) and `ClearingEngine.sol:100-109` (clears when `have >= need`). The late log is discarded at `ClearingEngine.sol:80`.

**Description.** The engine is designed to be order-independent, but it identifies obligations only by count. If the network delivers the same `ObligationRegistered` log twice (on a reorg replay, or a relayer retry), `have` reaches `need` with one obligation duplicated and one missing. The epoch clears on the wrong set, and when the missing log arrives it is silently ignored because `cleared[epoch]` is true. CLEARING_DESIGN invariant 5 says "a redelivered log changes nothing". The gate shows the team treats redelivery as possible: it de-duplicates by `eventId` and has a `Duplicate` event. The engine does not.

**Scenario.** Shown in `test_C04_redeliveredObligationIsDoubleCountedAndRealOneDropped`. The genuine set is {A->B 100, B->A 100}, which nets to zero. Delivering r0 twice and then the close clears {A->B 100, A->B 100}, and A pays B 200.

**Fix.** De-duplicate by the ledger's sequence number, which is already `topic2`:

```solidity
mapping(uint256 epoch => mapping(uint256 seq => bool)) private _seenSeq;
...
uint256 seq = log_.topic2;
if (_seenSeq[epoch][seq]) { emit DuplicateObligation(epoch, seq); return; }
_seenSeq[epoch][seq] = true;
```

Once `announcedCount` is known, also ignore `seq >= announcedCount[epoch]`. Clear when the number of distinct sequence numbers equals `need`.

---

### C-05 — Medium — Commitment-key squatting permanently blocks the real sponsor

**Location:** `WracklineGate.sol:186-188` (`id = commitmentIdOf(chain, contract, key)`, `if (c.status != Status.None) revert AlreadyCommitted`), and `commitmentIdOf` at `:311-317`. The status never returns to `None`.

**Description.** Each origin key (the settlement origin's `obligationId`, the saga origin's `sagaId`) has exactly one commitment slot, shared by everyone and burned forever once used. Keys are public before settlement, both on the origin chain and in the sponsor's own pending `commit` transaction. Anyone can take the slot first with a 1-unit commitment in a token they deployed (`commit` only requires the token to have code and to deliver exactly `amount`). The real sponsor's `commit` then reverts for good, even after the squatter reclaims. When the real origin event fires, it releases the squatter's dummy commitment and consumes the event id.

**Exploit.**
- `test_C05_keySquattingBlocksRealSponsorForever`: the attacker commits 1 unit of a junk token on KEY. The sponsor's `commit` reverts with `AlreadyCommitted`, and still reverts after the attacker reclaims.
- `test_C05_realEventReleasesSquatterCommitment`: the genuine callback releases the squatter's commitment.

No sponsor funds are lost, because the sponsor's transaction reverts. The impact is denial of the product for any key the attacker chooses, at the cost of gas plus one token deployment.

**Fix.** Separate the proof from the payout so that any number of sponsors can commit to a key:
- `commitmentId = keccak256(abi.encode(chainId, originContract, key, msg.sender, nonce))`, and store `keyId = keccak256(abi.encode(chainId, originContract, key))` in the commitment.
- In `route`, write only an O(1) proof record: `proofs[keyId] = Proof({ originAmount, eventId, provenAt: uint64(block.timestamp) })` (keep the first proof, or the maximum amount, as the product requires).
- Add a permissionless `release(bytes32 commitmentId)` that pays when `c.status == Funded`, `proofs[c.keyId].provenAt != 0`, `c.createdAt <= provenAt` (this keeps "commit before the event") and `originAmount >= c.minOriginAmount`.

If push-on-callback must stay, bound the number of commitments per key (for example 4) and iterate them in `route`, measuring the gas against the 400,000 callback limit. At a minimum, the docs should say that a key is first-come and can be squatted.

---

### C-06 — Low — The permissionless mock origin shares the watch and gate with the real origins (funding-drain griefing)

**Location:** `src/harness/WracklineEmitter.sol:35` (`emitSettlement` is open to anyone); `script/Config.sol:83-103` (`realPlusMock`, `ORIGIN_MODE=both`), where it is configured in the same watch as the real settlement and saga origins and sends to the same gate.

**Description.** Each `emitSettlement(key, amount)` on Sepolia costs the caller one cheap transaction. With `amount >= minOriginAmount` (the attacker picks the amount), it costs the watch one billed `react()` plus a callback request, and costs the gate one billed callback (about 32k to 120k gas on Base Sepolia, per `test/GasBudget.t.sol`). A loop of calls drains both balances. On the Reactive Network any debt stops all delivery ([docs](https://dev.reactive.network/economy)), so real settlement and saga releases stop silently until someone refunds. Commitments bound to the mock can also be released by anyone, which is documented. Funds are not at risk, because sponsors can still reclaim after the timelock.

**Fix.** Do not combine the mock with real origins in one watch/gate pair: drop `realPlusMock`, or deploy a separate watch and gate for mock runs. Or gate the emitter with `address public immutable OWNER; modifier onlyOwner` on `emitSettlement`, plus a per-block rate limit. Keep `docs/ORIGINS.md` in sync.

---

### C-07 — Low — `uint64` overflow in DetectionWatch's window check makes `react()` revert

**Location:** `DetectionWatch.sol:148`, `block.timestamp >= windowStart + r.windowSeconds`. Both operands are `uint64` and the addition is checked. The constructor (`:96-100`) checks `windowSeconds != 0` but sets no upper bound.

**Description.** With a large `windowSeconds` (for example `type(uint64).max` to mean "never reset"), the first event passes because `windowStart == 0` short-circuits. Every later event overflows and reverts `react()`. The detector then never trips, and every metric event is billed.

**PoC.** `test_C07_largeWindowMakesReactRevert`: the second event (5,000 against a cumulative cap of 1,000) reverts and `tripped()` is 0.

**Fix.** `if (windowStart == 0 || block.timestamp >= uint256(windowStart) + r.windowSeconds)`. Also bound the window in the constructor, for example `rule_.windowSeconds <= 365 days`.

---

### C-08 — Low — Balance-delta `deposit` without a reentrancy guard double-credits with hook tokens

**Location:** `SettlementVault.sol:55-62` and `FreezableVault.sol:35-42`. Slither reported both as `reentrancy-benign` and `reentrancy-events`.

**Description.** Both vaults measure `before`, call `transferFrom`, then credit `balanceOf(this) - before`. If the token calls back into the sender before moving the balance (ERC-777 `tokensToSend`, or any hook token), the sender can re-enter `deposit`. The outer delta then includes the inner deposit, so the attacker is credited `amount` once from the inner call and `2 * amount` from the outer, while depositing only `2 * amount`. The excess is withdrawn from other users' balances.

**PoC.** `test_C08_settlementVaultDepositDoubleCreditWithHookToken`: an honest user deposits 1,000. The attacker deposits 2 x 500 through re-entry, is credited 1,500, withdraws 1,500, and the vault holds 500 against an honest balance of 1,000. `test_C08_freezableVaultDepositDoubleCreditWithHookToken` shows the same on FreezableVault.

**Why Low.** `TOKEN` is immutable and the deployed token is the saga origin's plain test USDC, so this is not exploitable today. It becomes a theft bug if either vault is deployed with a hook token.

**Fix.** Add a `nonReentrant` modifier, the same 1/2 lock the gate uses, to `deposit` and `withdraw` in both vaults, or document and enforce a plain-ERC-20-only `TOKEN`.

---

### C-09 — Low — DetectionWatch can be tripped by whoever controls the metric, and the latch then blinds it

**Location:** `DetectionWatch.sol:131-185`. The demo source is `src/harness/MetricEmitter.sol`, which is permissionless by design.

**Description.** The detector trusts the metric value. With the demo `MetricEmitter`, anyone can call `emitWithdrawal(x, hugeAmount)` and freeze the guarded scope. That is a griefing freeze: withdrawals stop until the local guardian's timelocked unfreeze. For the suggested real metric (an ERC-20 `Transfer` value), anyone with a flash loan or a self-transfer can produce one large event, and anyone can spam small events to fill the tumbling cumulative window. After one trip, `latched = true` skips all events until the owner calls `rearm()`. If the guardian unfreezes before the owner re-arms, nothing is watching during that gap. The docs cover spurious trips from a wrong threshold, but not adversarial ones.

**Fix.** Use only metrics that an attacker cannot cheaply emit (a protocol's own event, emitted after authorisation). Filter on an indexed field where possible (subscribe with `topic1 = <account>` or `topic2`), or ignore `from == to` transfers. Make `rearm` part of the unfreeze runbook, or auto-rearm when the receiver unfreezes (that needs a callback the other way, so in practice document it). Treat the detector as best-effort containment, not a control.

---

### C-10 — Low — The previous owner stays a guardian after `transferOwnership`, and transfer is single-step

**Location:** `GuardianController.sol:38` (`isGuardian[owner_] = true`) and `:68-72` (`transferOwnership` does not touch `isGuardian` and has no accept step). `BreakerReceiver.setGuardian` (`BreakerReceiver.sol:150`) is also single-step.

**Description.** Rotating ownership away from a compromised or retiring key does not revoke that key's ability to `trip`. Trips are one-way, so the old key can keep freezing destinations. Each fresh trip also cancels any pending local unfreeze (`BreakerReceiver.sol:103-106`). A typo in `transferOwnership` or `setGuardian` cannot be undone.

**PoC.** `test_C10_previousOwnerStaysGuardianAfterTransfer`.

**Fix.** In `transferOwnership`, also clear the old owner's guardian role (`isGuardian[owner] = false; emit GuardianSet(owner, false);`), or document that the new owner must call `setGuardian(old, false)`. Use two-step `transferOwnership` / `acceptOwnership` here and for `BreakerReceiver.setGuardian`.

---

### C-11 — Informational — A failed settlement callback cannot be retried

**Location:** `ClearingEngine.sol:109-130` sets `cleared[epoch] = true` and requests exactly one callback. Nothing on either chain can re-request it.

**Description.** If `applyNetting` reverts (out of gas after the proxy's deductions, the vault in debt at delivery, or `LengthMismatch`), the vault's `settled[epoch]` stays false. The engine still believes the epoch is cleared. The Reactive Network has no acknowledgement, so the netting result is lost.

**Gas measured** (`test_gas_*` in `ClearingAuditPoC.t.sol`):
- `applyNetting` with 7 payments, each writing the payer, a fresh receiver slot and a fresh shortfall slot: 455,017 gas for the vault alone. This deliberately overestimates, because 8 participants cannot form 7 distinct pairs. `script/deploy.sh` defaults `CALLBACK_GAS` to 600,000, from which the proxy withholds `_extraGas` and `_maxChargeGas`. The margin is thin but positive. The E2E test uses 500,000.
- `react()` clearing a full epoch (16 obligations, 8 participants, no-op system mock): 291,986 gas, well under the 900,000 cap on reactive transactions.

**Fix.** Keep `CALLBACK_GAS >= 700k`, or re-measure against the real proxy's `_extraGas` and `_maxChargeGas`. Add a permissionless `retrySettlement(epoch)` on the engine that re-requests the stored payload if the vault has not settled. The vault is already idempotent through `settled[epoch]`. Alternatively, store the payment set on the vault side via a second, cheaper "commit" callback.

### C-12 — Informational — No collateral lock between close and settlement

`SettlementVault.withdraw` (`SettlementVault.sol:64-70`) is always open. A net payer who sees `ClearingRequested` can withdraw before `applyNetting` lands, and their payment becomes a `Shortfall`. Combined with C-03, settlement is voluntary. The C-03 lock-at-registration fix also resolves this.

### C-13 — Informational — A commitment cannot choose between saga outcomes

`commitmentIdOf` (`WracklineGate.sol:311-317`) does not include `topic0`. `Config.realOrigins` subscribes to both `SagaRecovered` and `SagaRolledBack` on the same vault, so the first of either releases a commitment for that `sagaId`. That matches the README's intent ("either terminal event"), but a sponsor who wants to pay only on recovery cannot express it. To allow this, add an optional `requiredTopic0` (or `kind`) to `CommitParams` and pass `log_.topic0` in the payload.

### C-14 — Informational — Timelock edges

- The reclaim-vs-release race is inherent. `reclaim` is allowed at `reclaimAfter` (`WracklineGate.sol:227`). A sponsor watching the origin chain can reclaim the moment the origin event is mined but before the callback lands. Its event is then `Unmatched`. The minimum delay protects only events well before `reclaimAfter`. Document that beneficiaries should treat `reclaimAfter - latency` as the real deadline.
- `MIN_RECLAIM_DELAY` (`WracklineGate.sol:158`) and `UNFREEZE_DELAY` (`BreakerReceiver.sol:74`) accept 0. With 0, `requestUnfreeze` and `executeUnfreeze` can run in one block, which is a by-configuration bypass of the stated "slow unfreeze". The defaults in `deploy.sh` are 3,600 seconds. Add a constructor floor, for example `>= 10 minutes`.

### C-15 — Informational — Documentation claims the code does not enforce

| Claim | Where | Reality |
|---|---|---|
| "thresholds are owner-settable" | `DetectionWatch.sol:23` | `rule` is set only in the constructor. No setter exists |
| "Hard caps: 8 participants … enforced by the ledger" | CLEARING_DESIGN decision 8 | The ledger caps obligations only (C-02). "2 tokens" does not apply: ledgers are single-token |
| "react() never reverts, for any input, including a participant over the cap" | CLEARING_DESIGN invariant 7 | It reverts (C-01, C-02) |
| "a redelivered log changes nothing" | CLEARING_DESIGN invariant 5 | False for `ObligationRegistered` (C-04). The narrower claim at `ClearingEngine.sol:17`, that a log cannot double-*clear*, is true |
| "A fake debt only ever hurts the person who made it" | CLEARING_DESIGN decision 3 | False (C-01, C-03) |
| `SkipReason.Paused` / `pause()` "Stop receiving events" | `WracklineWatch.sol:50,223` | `Paused` is never used, and `react()` does not check `active`. Logs already queued are still processed after `pause()` |
| "keeps net positions per (ledger, epoch, token, participant)", "serves ledgers on several chains" | CLEARING_DESIGN components | The engine has one immutable `LEDGER` and one origin chain |

### C-16 — Informational — Robustness and compatibility nits

- `SettlementVault` calls `TOKEN.transferFrom` and `TOKEN.transfer` through the typed interface (`:58,68`). A USDT-style token that returns no data reverts on decoding, so the vault would be unusable. `FreezableVault` and the gate handle this case.
- `Guardable` (`Guardable.sol:27,36`) does not check that `BREAKER` is a receiver. An EOA or wrong address makes every `whenNotFrozen` call revert, freezing the contract permanently. `FreezableVault`'s constructor lacks a zero check on `token_` (Slither). Add `breaker_.code.length != 0` and `token_ != address(0)` checks.
- `ObligationLedger` accepts `maxObligationsPerEpoch == 0` (unusable) or very large values (quadratic `ClearingMath` cost against the 900k react cap). Bound it, for example to 1..32.
- `DetectionWatch` windows use Lasna's `block.timestamp` at delivery, not the origin's event time, so delivery batching can shift events between windows.
- `BreakerWatch` and `DetectionWatch` have no `pause` or unsubscribe path. Winding them down means draining their funds into debt.
- `BreakerReceiver` keeps the first `FrozenInfo` on re-trips (`AlreadyFrozen`), so `since` and `originTxHash` do not show the latest trip. Monitoring should read events.

---

## Checked and found sound

**Release path (WracklineGate / WracklineWatch)**
- **Callback authentication.** `route` requires `msg.sender == _SERVICE_PROVIDER` (the immutable callback proxy) and `rvmId_ == _CALLBACK_SENDER` (the immutable watch), checked by the library at `AbstractPayer._onlyServiceProvider` and `AbstractCallback._onlyCallbackSender`. A direct call carrying the right rvmId reverts (`test_refuted_directRouteCallWithSpoofedRvmIdReverts`). Another reactive contract cannot drive the gate, because the proxy injects its address and that address fails the check. `BreakerReceiver.trip` and `SettlementVault.applyNetting` use the same two guards (refuted in `test_refuted_unfreezeTimelockCannotBeBypassed`).
- **Origin chain and contract confusion.** Both `commitmentIdOf` and `eventIdOf` bind `originChainId` and `originContract` through `abi.encode`. The mock emitter, or any other configured origin, cannot release a commitment bound to the real settlement origin (`test_refuted_otherOriginContractCannotReleaseKey`). The watch matches on all three of (chainId, emitter, topic0), and the constructor rejects zero, wildcard and `REACTIVE_IGNORE` values.
- **Id collisions.** The ids use `keccak256(abi.encode(...))` over fixed-width fields, so there is no packed-encoding ambiguity. `(txHash, logIndex)` uniquely identifies a log.
- **Replay and double release.** `routed[eventId]` blocks redelivery. The status machine is None -> Funded -> {Released | Reclaimed}, terminal, with no path back to Funded. `reclaim` requires Funded, and `route` releases only Funded.
- **Reentrancy.** `commit`, `reclaim`, `route` and `claim` share one lock, and the PoC hostile tokens in the existing tests are blocked. Effects come before interactions in `reclaim`, `route` and `claim`.
- **Fee-on-transfer and rebasing tokens** are refused by the strict balance delta in `commit`. **Return values:** `_succeeded` accepts empty or `true`, and rejects `false` and short data. `_tryPush` caps gas (100k), copies at most 32 bytes (return-bomb safe), and accepts empty or exactly `1`. A token chosen by one sponsor cannot affect other tokens' escrow, because the escrow is keyed per token.
- **No admin path** in the gate. Authority is immutable. `setGate` is once-only, owner-only, and rejects zero and self.
- **`react()` revert paths in WracklineWatch.** Every decode is preceded by `opCode` and `data.length` checks. Calldata slices are in bounds. There is no arithmetic that can overflow in practice.
- **Gas.** The gate's worst case is about 215k (repo `GasBudget.t.sol`) against the requested 400k.

**Breaker**
- `BreakerWatch` and `DetectionWatch` pin chain, emitter and topic0. Fan-out is bounded by `MAX_DESTINATIONS = 8`. `setDestinations` is once-only and owner-only.
- `BreakerReceiver`: a fresh trip cancels a pending unfreeze before the already-frozen short-circuit. Unfreeze is guardian-only and timelocked. A trip during the delay forces a new request (refuted bypass). No cross-chain unfreeze exists. GLOBAL is honoured in `isFrozen`, and unfreezing a scope does not lift GLOBAL.
- `Guardable` has an immutable breaker and scope. `FreezableVault.withdraw` follows checks-effects-interactions.
- `DetectionWatch`'s saturating add on `windowSum` is correct. The latch prevents repeated cost.

**Clearing (apart from the findings above)**
- `ObligationLedger`: the debtor is always `msg.sender`. Self-debt, zero creditor and zero amount are rejected. `requestClearing` is clearer-only and advances the epoch in the same transaction, so no obligation can land in a closed epoch.
- For distinct logs in any order, the engine waits for `announcedCount` and clears once. The vault's `settled[epoch]` makes a replayed callback a no-op (existing test).
- `ClearingMath` with in-range amounts: no division, so no rounding. Each greedy step zeroes at least one balance and the final step zeroes two, so at most n-1 payments are made and the `n-1` buffer is enough. In the greedy split each participant is only a payer or only a receiver, so ordering inside `applyNetting` cannot spend credit received in the same epoch.
- Shortfall accounting conserves value: `pay = min(amount, balance)`, the receiver is credited only `pay`, and `coverShortfall` is bounded by both `owed` and the payer's balance. It can move only the named payer's funds to the named receiver. Vault solvency holds, except under C-08.
- **Upgradeability:** none. All authority bindings are immutables. Deploy-cycle breaking (setGate, setDestinations, and the predicted vault address with a readback in `deploy.sh`) is correct.

---

## Slither triage (28 results, `.tools/slither.txt`)

| # | Detector (impact) | Location | Verdict | Reason |
|---|---|---|---|---|
| 1 | reentrancy-balance (High) | `WracklineGate.commit` L175-217, `before` read at L198, checked at L203 | **False positive** | `commit` is `nonReentrant`, as are all of the gate's other token-moving functions. A re-entrant token can only add tokens to the gate, which at worst lets the sponsor top up a fee-on-transfer shortfall themselves. The gate still holds exactly `amount` for the commitment, and I9 holds |
| 2 | reentrancy-no-eth (Medium) | `BreakerWatch.react` L100-131 (`++requested` after `SYSTEM.requestCallbackV_1_0`) | **False positive** | The callee is the trusted system contract at `0x8888…8888`. `react` is `onlySystem`. `requested` is a counter with no security role |
| 3 | uninitialized-local | `SettlementVault.applyNetting` `shortfalls` | False positive | Zero-initialisation is intended |
| 4 | uninitialized-local | `ClearingMath.netPositions` `count` | False positive | Same |
| 5 | uninitialized-local | `ClearingMath._extremes` `highest` | False positive | Intended 0 baseline: only positive balances count as receivers |
| 6 | uninitialized-local | `ClearingMath._extremes` `lowest` | False positive | Intended 0 baseline: only negative balances count as payers |
| 7 | uninitialized-local | `ClearingMath.clear` `p` | False positive | Same |
| 8 | missing-zero-check | `FreezableVault` constructor `token_` | **True, Informational** | Demo contract. A zero token makes deposit revert and loses nothing. Folded into C-16 |
| 9 | calls-loop | `WracklineWatch._subscribeAll` (constructor) | False positive | Calls go to the trusted SYSTEM. Bounded by `MAX_ORIGINS = 8`. One call per criteria set is a protocol rule |
| 10 | calls-loop | `WracklineWatch._unsubscribeAll` (pause) | False positive | Same |
| 11 | calls-loop | `WracklineWatch._subscribeAll` (resume) | False positive | Same |
| 12 | calls-loop | `BreakerWatch.react` fan-out | False positive | Calls go to SYSTEM. Bounded by `MAX_DESTINATIONS = 8`. The system call does not revert on a bad destination |
| 13 | calls-loop | `DetectionWatch.react` fan-out | False positive | Same |
| 14 | reentrancy-benign | `FreezableVault.deposit` | **True positive, escalated** | Real with hook tokens: double credit. See **C-08** |
| 15 | reentrancy-benign | `SettlementVault.deposit` | **True positive, escalated** | See **C-08** |
| 16 | reentrancy-benign | `WracklineWatch.react` (`++requested` after the callback request) | False positive | Trusted SYSTEM callee. Counter only |
| 17 | reentrancy-events | `FreezableVault.deposit` (`Deposited`) | Covered by C-08 | Event ordering is a symptom of the same missing guard |
| 18 | reentrancy-events | `SettlementVault.deposit` (`Deposited`) | Covered by C-08 | Same |
| 19 | reentrancy-events | `WracklineWatch.pause` (`SubscriptionsChanged`) | False positive | Trusted SYSTEM callee. Owner-only |
| 20 | reentrancy-events | `WracklineWatch.react` (`Requested`) | False positive | Trusted SYSTEM callee |
| 21 | reentrancy-events | `BreakerWatch.react` (`FreezeRequested`) | False positive | Trusted SYSTEM callee |
| 22 | reentrancy-events | `DetectionWatch.react` (`FreezeRequested`) | False positive | Trusted SYSTEM callee |
| 23 | reentrancy-events | `FreezableVault.withdraw` (`Withdrawn`) | False positive (Informational) | Checks-effects-interactions is followed. Only event order differs. A re-entrant withdraw is bounded by the balance already decremented |
| 24 | reentrancy-events | `SettlementVault.withdraw` (`Withdrawn`) | False positive (Informational) | Same |
| 25 | timestamp | `WracklineGate.commit` `reclaimAfter < minimum` | False positive | The delay is hours. Validator drift is seconds |
| 26 | timestamp | `WracklineGate.reclaim` | False positive | Same (see C-14 for the inherent race, which is unrelated to drift) |
| 27 | timestamp | `BreakerReceiver.executeUnfreeze` | False positive | Same |
| 28 | timestamp | `DetectionWatch.react` window check | False positive as a timestamp issue | But the same expression overflows `uint64`: see **C-07** |

Slither's line numbers match the current files. Slither did not flag C-01 through C-05. They are logic and design issues outside its detectors.
