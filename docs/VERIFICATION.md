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

The origins are Wrackline's own `SettlementDesk`, `SagaDesk` and `TestUSD` ([ORIGINS.md](ORIGINS.md)).

| Claim | Check |
|---|---|
| `SettlementExecuted` `topic0` equals the hash of its signature | `OriginEvents.t.sol: test_settlementTopicMatchesSignature` |
| `SettlementExecuted` is LOG4 with two data words, amount at byte offset 32 | `test_settlementEmittedLogShape` (compiler-generated log) |
| The saga topics equal their signatures | `test_sagaTopicsMatchSignatures` |
| Saga events are LOG3 with the amount as the first data word | `test_sagaEmittedLogShape` |
| `SagaContained` (a partial-unwind event of the earlier saga origin) is not subscribed | `test_containedIsNotASubscribedTopic` |
| A `SagaRecovered` log recorded on Base Sepolia (tx `0xd80de353…`) decodes to 119,400,000 | `test_recordedSagaLogDecodes` |
| Both deployed desks contain the watched event hashes | `script/preflight.sh origins` |
| A settlement releases the payout committed to the debtor's obligation, and not below the minimum | `NativeOrigins.t.sol: test_settlementReleasesThePayoutCommittedToTheDebtorsObligation`, `test_settlementBelowTheMinimumDoesNotRelease` |
| Nobody can settle someone else's obligation; each obligation settles once | `test_anotherAccountCannotSettleSomeoneElsesObligation`, `test_anObligationSettlesOnce` |
| A saga recovery releases only the recovery commitment; a roll-back releases an any-outcome commitment | `test_sagaRecoveryReleasesOnlyTheRecoveryCommitment`, `test_sagaRollBackReleasesAnyOutcomeCommitment` |
| Only the agent ends a saga until the deadline; a completed saga emits nothing watched | `test_onlyTheAgentEndsASagaUntilTheDeadline`, `test_completedSagaPaysTheRecipientAndEmitsNothingWatched` |
| TestUSD mint is capped per call | `test_testUsdMintIsCappedPerCall` |
| The amount the watch decodes is the settled amount | `testFuzz_settlementAmountIsWhatTheWatchDecodes` |
| The mock emits exactly the `SettlementDesk` shape, carries a MOCK notice and is owner-only | `WracklineEmitter.t.sol: test_emitsExactlyTheSettlementDeskShape`, `test_carriesAVisibleMockNotice`, `test_mockEmitterIsOwnerOnly` |

## 2. Watch

| Claim | Check |
|---|---|
| One subscription per origin, emitter pinned, three wildcard topics | `test_subscribesOncePerOriginWithExactArguments` |
| Bad configuration is rejected | `test_constructorRejectsBadConfig` |
| `react()` only accepts the system contract | `test_reactOnlyFromSystem` |
| `react()` never reverts, on any input | `testFuzz_reactNeverReverts`, `testFuzz_reactNeverRevertsOnTrustedOrigins` (512 runs each) |
| `seen == requested + skipped` always | the second fuzz test |
| The callback carries the decoded fields and a reserved slot 0 | `test_settlementEventRequestsCallbackWithDecodedFields` |
| The recorded saga log produces a callback for 119.4M | `test_recordedSagaLogRequestsCallbackFor119_4M` |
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
| The callback records a proof and moves nothing; release pays the committed amount and emits the receipt | `test_routeRecordsProofAndMovesNothing`, `test_releasePaysBeneficiaryAndEmitsReceipt` |
| Origin amount is never the payout | `test_originAmountIsNeverThePayoutAmount` |
| A direct caller cannot release, even with the right injected address | `test_routeRejectsDirectCallerEvenWithCorrectRvmId` |
| A different reactive contract cannot release through the real proxy path | `test_routeRejectsWrongReactiveContractThroughRealProxy` |
| A forged slot 0 is overwritten, so the lie has no effect | `test_proxyOverwritesAnAttackerSuppliedSlotZero` |
| A second delivery of the same log is a duplicate; a commitment releases once | `test_secondDeliveryOfSameLogIsDuplicate`, `test_releaseTwiceIsImpossible` |
| No release without a proof, with a proof recorded before the commit, or below the minimum | `test_releaseWithoutProofReverts`, `test_proofRecordedBeforeCommitCannotRelease`, `test_belowOriginMinimumKeepsCommitmentFundedAndRetryable` |
| `requiredTopic0` accepts only that outcome; 0 accepts any | `test_requiredTopic0AcceptsOnlyThatOutcome`, `test_requiredTopic0ZeroAcceptsAnyOutcome` |
| Commitments are scoped by origin chain and contract | `test_commitmentsAreScopedByOriginChainAndContract` |
| A token returning `false`, reverting, burning gas, or returning a huge payload cannot fail the release | `test_tokenReturningFalseFallsBackToEscrow`, `test_revertingTokenFallsBackToEscrow`, `test_gasBurningTokenCannotFailTheRelease`, `test_returnBombTokenCannotFailTheRelease` |
| No-return tokens (USDT-style) work | `test_commitWorksWithNoReturnToken`, `test_noReturnTokenIsPaidDirectly` |
| Escrowed payouts can be claimed once | `test_claimWithdrawsEscrowedPayoutOnce`, `test_claimIsOnlyForTheCaller` |
| Re-entry into claim, reclaim, release and commit is blocked by the lock itself | `test_reentryIntoClaimIsBlockedByTheLock`, `...Reclaim...`, `...Release...`, `...Commit...` (assert the `Reentrancy` selector) |
| Reclaim is sponsor-only, after the delay, once | `test_reclaimReturnsFundsAfterTheDelayOnly`, `test_reclaimIsSponsorOnly`, `test_reclaimTwiceOrAfterReleaseIsImpossible` |
| A late callback cannot pay a reclaimed commitment | `test_eventAfterReclaimPaysNothing` |
| A gate in debt, or a request under 100,000 gas, is not delivered | `test_callbackInDebtIsNotDelivered`, `test_callbackUnderMinimumGasIsDropped` (harness behaviour, see Not checked) |
| The gate has no admin or rescue path | `test_externalSurfaceIsExactlyTheReviewedList` (pins all 16 external functions) |
| The real callback proxy works with the gate and a 6-decimal TestUSD | `BaseSepoliaFork.t.sol` (6 tests, fork) |

## 4. System properties

| Claim | Check |
|---|---|
| The gate's balance always equals funded commitments plus unclaimed escrow | `Invariants.t.sol: invariant_gateBalanceEqualsWhatItOwes` (128 runs, 6,144 calls) |
| Independent bookkeeping agrees with the contract's | `invariant_ghostLedgerBalances` |
| A commitment is never released twice | `invariant_neverMoreReleasesThanCommitments`, `testFuzz_neverPaysMoreThanCommittedAndNeverTwice` |
| Full flow: event, `react`, request, delivery, proof, release, for both origins | `EndToEnd.t.sol` |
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
  (slot overwrite, 100,000 gas minimum, debt blocks delivery). Every live delivery (`docs/EVIDENCE.md`) went through the
  real proxy and behaved consistently with it, but the 100,000-gas and debt behaviours were not exercised live.
- **The deployed desks' bytecode versus `src/origins/`.** `preflight.sh origins` checks code size and the event topics, not a byte-for-byte match.
- **Gas on real networks.** The harness measured about 120,000 for a callback. Two live deliveries used about 163,000
  gas in total, which includes the proxy's own overhead. The worst case (a token that burns its allowance) was not
  exercised live.
- **Reentrancy through the origin token's hooks beyond the cases tested.** The lock covers every mutating function.
- **No formal verification and no external audit.**
- **`WracklineWatch` behaviour when the real system contract is in debt-induced silence.** That state cannot be
  observed from inside the contract, which is why the counters and `preflight.sh health` exist.
