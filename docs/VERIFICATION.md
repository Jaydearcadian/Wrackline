# Verification matrix

Every claim the project makes, mapped to the test or command that checks it. A claim with no check is listed under
"Not checked".

## How to run

```bash
forge test                                                       # offline, deterministic
LASNA_RPC=https://lasna-rpc.rnk.dev/ \
BASE_SEPOLIA_RPC=https://sepolia.base.org \
  forge test --match-path "test/fork/*"                          # against the real networks
script/preflight.sh origins                                      # live, read-only
script/evidence.sh ...                                           # after a live run, see docs/RUNBOOK.md
```

## 1. Origin facts

| Claim | Check |
|---|---|
| Cleara `topic0` equals the hash of its nine-field signature | `OriginEvents.t.sol: test_clearaTopicMatchesSignature` |
| Cleara emits LOG4, six data words, amount at byte offset 128 | `test_clearaEmittedLogShape` (compiler-generated log) |
| Talos topics equal their signatures | `test_talosTopicsMatchSignatures` |
| Talos emits LOG3 with amount as the first data word | `test_talosEmittedLogShape` |
| `SagaContained` is deliberately not subscribed | `test_containedIsNotASubscribedTopic` |
| The real captured Talos log decodes to 119,400,000 | `test_realTalosFixtureDecodes` |
| Both deployed contracts contain those event hashes | `script/preflight.sh origins` |
| The watch decodes logs emitted by the owner's REAL, unmodified Cleara and Talos contracts | `RealOrigins.t.sol` (9 tests; builds the vendored sources with `origins/build.sh`, drives the real lifecycles) |
| A real Talos partial unwind emits `SagaContained` and the watch stays inert | `test_realTalosPartialUnwindEmitsContainedAndPaysNothing` |
| A twin deployment of the same Cleara code is ignored | `test_sameCodeDifferentDeploymentIsIgnored` |
| The mock emits the same shape as Cleara | `WracklineEmitter.t.sol: test_emitsExactlyTheClearaV2Shape` |

## 2. Watch

| Claim | Check |
|---|---|
| One subscription per origin, emitter pinned, three wildcard topics | `test_subscribesOncePerOriginWithExactArguments` |
| Bad configuration is rejected | `test_constructorRejectsBadConfig` |
| `react()` only accepts the system contract | `test_reactOnlyFromSystem` |
| `react()` never reverts, on any input | `testFuzz_reactNeverReverts`, `testFuzz_reactNeverRevertsOnTrustedOrigins` (512 runs each) |
| `seen == requested + skipped` always | the second fuzz test |
| The callback carries the decoded fields and a reserved slot 0 | `test_clearaEventRequestsCallbackWithDecodedFields` |
| The real Talos log produces a callback for 119.4M | `test_realTalosLogRequestsCallbackFor119_4M` |
| A spoofed emitter or wrong chain is ignored | `test_spoofedEmitterWithRealTopicIsIgnored`, `test_wrongChainWithRealEmitterIsIgnored` |
| Dust floors are per origin, in origin units | `test_dustFloorIsPerOriginUnits`, `test_belowDustFloorIsCountedNotRequested` |
| Malformed shapes are skipped, not reverted | `test_malformedShapesAreSkippedNeverReverted` |
| Unset gate skips rather than requesting to `address(0)` | `test_gateNotSetSkipsInsteadOfRequestingToZero` |
| `setGate` is owner-only, once, non-zero | `test_setGateOnceOnlyOwnerNoZero` |
| `pause` removes every subscription, `resume` restores them | `test_pauseRemovesEverySubscriptionAndResumeRestoresThem` |
| `resume` settles debt first | `test_resumeSettlesDebtFirst` |
| The real Lasna system contract accepts our subscriptions and `requestCallbackV_1_0` | `LasnaFork.t.sol` (5 tests, fork) |
| The real system contract emits `CallbackRequest` with our chain, requester, recipient, gas and payload | `test_realRequestCallbackEmitsCallbackRequest` (fork) |

## 3. Gate

| Claim | Check |
|---|---|
| Commit escrows exactly the amount and stores the terms | `test_commitEscrowsFundsAndStoresTerms` |
| Bad parameters, short reclaim delay, double commit, fee-on-transfer all revert | `test_commitRejectsBadParams`, `test_commitEnforcesMinimumReclaimDelay`, `test_commitCannotOverwriteAnExistingCommitment`, `test_commitRejectsFeeOnTransferToken` |
| Release pays the committed amount and emits the receipt | `test_routeReleasesToBeneficiaryAndEmitsReceipt` |
| Origin amount is never the payout (18 vs 6 decimals) | `test_originAmountIsNeverThePayoutAmount` |
| A direct caller cannot release, even with the right injected address | `test_routeRejectsDirectCallerEvenWithCorrectRvmId` |
| A different reactive contract cannot release through the real proxy path | `test_routeRejectsWrongReactiveContractThroughRealProxy` |
| A forged slot 0 is overwritten, so the lie has no effect | `test_proxyOverwritesAnAttackerSuppliedSlotZero` |
| A second delivery of the same log pays nothing | `test_secondDeliveryOfSameLogPaysNothing` |
| Events for a released, missing or below-minimum commitment do not pay | `test_differentLogForReleasedKeyIsUnmatchedNotPaid`, `test_eventWithNoCommitmentIsUnmatchedAndConsumed`, `test_belowOriginMinimumKeepsCommitmentFundedAndRetryable` |
| Commitments are scoped by origin chain and contract | `test_commitmentsAreScopedByOriginChainAndContract` |
| A token returning `false`, reverting, burning gas, or returning a huge payload cannot fail the callback | `test_tokenReturningFalseFallsBackToEscrow`, `test_revertingTokenFallsBackToEscrow`, `test_gasBurningTokenCannotFailTheCallback`, `test_returnBombTokenCannotFailTheCallback` |
| No-return tokens (USDT-style) work | `test_commitWorksWithNoReturnToken`, `test_noReturnTokenIsPaidDirectly` |
| Escrowed payouts can be claimed once | `test_claimWithdrawsEscrowedPayoutOnce`, `test_claimIsOnlyForTheCaller` |
| Re-entry into claim, reclaim and commit is blocked by the lock itself | `test_reentryIntoClaimIsBlockedByTheLock`, `...Reclaim...`, `...Commit...` (assert the `Reentrancy` selector) |
| Reclaim is sponsor-only, after the delay, once | `test_reclaimReturnsFundsAfterTheDelayOnly`, `test_reclaimIsSponsorOnly`, `test_reclaimTwiceOrAfterReleaseIsImpossible` |
| A late callback cannot pay a reclaimed commitment | `test_eventAfterReclaimPaysNothing` |
| A gate in debt, or a request under 100,000 gas, is not delivered | `test_callbackInDebtIsNotDelivered`, `test_callbackUnderMinimumGasIsDropped` (harness behaviour, see Not checked) |
| The gate has no admin or rescue path | `test_externalSurfaceIsExactlyTheReviewedList` (pins all 16 external functions) |
| The real callback proxy and Talos' tUSDC work with the gate | `BaseSepoliaFork.t.sol` (6 tests, fork) |

## 4. System properties

| Claim | Check |
|---|---|
| The gate's balance always equals funded commitments plus unclaimed escrow | `Invariants.t.sol: invariant_gateBalanceEqualsWhatItOwes` (128 runs, 6,144 calls) |
| Independent bookkeeping agrees with the contract's | `invariant_ghostLedgerBalances` |
| A commitment is never released twice | `invariant_neverMoreReleasesThanCommitments`, `testFuzz_neverPaysMoreThanCommittedAndNeverTwice` |
| Full flow: event, `react`, request, delivery, payout, for both real origins | `EndToEnd.t.sol` |
| A missing event ends in the sponsor's refund | `test_originEventNeverHappensSponsorReclaims` |
| 400,000 gas covers the worst case with headroom | `GasBudget.t.sol` (happy path about 120k, worst about 215k) |
| The evidence script finds the receipt it looks for | `EvidenceSelector.t.sol` |
| The evidence script fails closed on missing or false hops | run on live data with bogus hashes: UNVERIFIED and FAIL, exit 1 |

## 5. Mutation checks

The suite was run against deliberately broken copies of the gate. Each one must fail the suite. All were caught.

| Mutant | Caught |
|---|---|
| Drop `onlyCallbackSender` | yes |
| Drop `onlyServiceProvider` | yes |
| Drop `nonReentrant` on `route` | yes |
| Drop the per-log replay guard | yes |
| Pay the origin amount instead of the committed amount | yes |
| Reclaim without waiting | yes |
| Reclaim by anyone | yes |
| Ignore the origin minimum | yes |
| Copy unbounded return data | yes |
| Failed payout not credited to escrow | yes (invariant) |
| Escrow credited on a successful payout | yes (invariant) |
| `claim` does not zero the balance | yes (invariant) |
| `reclaim` leaves the commitment funded | yes (invariant) |

These were one-off runs, not a standing tool. Re-run them by editing the gate by hand. Mutation testing is not an audit.

## Not checked

- **Independence.** The live runs used origins that the same operator deployed and controls. See `docs/EVIDENCE.md`.
- **`getCallbacks`.** The system contract's delivery getter returned empty for deliveries that the proxy row proves
  happened. It is not relied on. The cause is unknown.
- **Gate-side failure live.** The watch-side failure (an unfunded watch, `docs/EVIDENCE.md` Run E) and the reclaim path (Run D) were exercised live. A gate in debt, a callback under 100,000 gas and a reverting recipient were not.
- **`preflight.sh health` during a real failure.** It reads debt, so it should flag one, but it was not run while watch2 was in debt.
- **The harness is a model of the proxy.** `MockCallbackProxy` implements the three behaviours the docs describe
  (slot overwrite, 100,000 gas minimum, debt blocks delivery). Two live deliveries (`docs/EVIDENCE.md`) went through the
  real proxy and behaved consistently with it, but the 100,000-gas and debt behaviours were not exercised live.
- **Cleara's deployed bytecode versus its source.** Only the event topic was matched.
- **Gas on real networks.** The harness measured about 120,000 for a callback. Two live deliveries used about 163,000
  gas in total, which includes the proxy's own overhead. The worst case (a token that burns its allowance) was not
  exercised live.
- **Reentrancy through the origin token's hooks beyond the cases tested.** The lock covers every mutating function.
- **No formal verification and no external audit.**
- **`WracklineWatch` behaviour when the real system contract is in debt-induced silence.** That state cannot be
  observed from inside the contract, which is why the counters and `preflight.sh health` exist.
