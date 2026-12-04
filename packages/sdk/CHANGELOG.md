# Changelog

All notable changes to `@wrackline/sdk`. Semver within 0.x: a minor version may change the API, a patch version does
not. The recorded deployment addresses (`DEPLOYMENTS`) are data: a redeploy ships as a minor version, and its entry
lists the changed addresses.

## Unreleased: contract audit fixes

0.1.0 has not been published, so these changes ship in the first published version; "breaking" is relative to the
0.1.0 entry below. Follows the contract changes of the 2026-12 audit (docs/audit/CONTRACT_CHANGES.md). **Every
contract must be redeployed**: until the redeploy is recorded, the addresses in `DEPLOYMENTS` name the retired
contracts, and reads against them fail to decode with these ABIs. Breaking changes are marked (breaking).

### Release (gate)

- (breaking) `commitmentIdOf(originChainId, originContract, key, sponsor, requiredTopic0 = 0n)`: the id is bound to the
  sponsor (the account that sends `commit`) and the required outcome. Calling it without a sponsor throws
  `INVALID_ARGUMENT`. New `keyIdOf(originChainId, originContract, key)` (the old 3-argument encoding).
- (breaking) `CommitParams` needs `sponsor` and takes `requiredTopic0` (bigint or 32-byte hex; 0 = any outcome).
  `prepareCommit` validates the uint128/uint64 ranges and names the sponsor-bound id in the commit's description.
  New `commitmentIdForParams(p)`, `outcomeLabel(topic0)`, `ANY_OUTCOME`.
- (breaking) `getCommitment` args need `sponsor` (and optionally `requiredTopic0`). `Commitment` gains `createdSeq`,
  `keyId` and `requiredTopic0`.
- The callback now records a proof; payout is a separate `release`. New `getProof(clients, gate, eventId)` (reads
  `proofOf`), `checkRelease(commitment, proof)` (the gate's checks, offline, in order), `findProof(clients, gate,
  commitmentOrId, opts)` (walks `Proven` logs filtered by `keyId` and the required outcome, picks a proof with
  `seq > createdSeq` and `originAmount >= minOriginAmount`, reports where it stopped), `prepareRelease(gate,
  commitmentId, eventId)`, `PROOF_SCAN_MAX_WINDOWS`.
- Events: `EVENT_SIGNATURES` / `TOPICS` gain `proven` and `committed` (with the trailing `requiredTopic0`); new
  `PROVEN_EVENT` and `COMMITTED_EVENT` ABI items. `Wracklined` is unchanged but is now emitted in the release
  transaction.
- (breaking) `verifyRun` checks the two-transaction flow: `destTx` is the callback (it must carry `Proven`, whose
  `eventId` and `keyId` are recomputed from the origin log) and the new `releaseTx` carries `Wracklined` (it must use
  that proof; the released commitment's id must recompute from the origin key and its recorded sponsor and outcome).
  Without `releaseTx` the payout row is UNVERIFIED. Hop rows are renumbered (5 release, 6 binding).
- `WatchState.counters.skippedPaused`. A paused watch is now a `warning` (was `info`).

### Clearing

- (breaking) Removed `prepareCoverShortfall` and `SettlementView.shortfalls` (shortfalls cannot occur any more);
  `getSettlement(clients, vault, epoch, accounts)` drops the `pairs` argument and returns `unwound`, `closedAt`,
  `unwindableAt`, `settlementTimeout`, `chainTime`, `unwindable`, `lockers`, and per account `balance` (free) and
  `locked` (this epoch).
- New `prepareUnwind(vault, epoch)`, `getCollateral(clients, vault, account, currentEpoch, { epochs })` (free balance
  plus locks in recent epochs), `prepareRegister(clients, { ledger, debtor, creditor, amount })` (every ledger check
  from chain state; deposits the shortfall of the debtor's FREE vault balance first).
- `LedgerState` gains `vault`, `vaultBound`, `maxParticipants`, `minAmount`, `currentEpochParticipants`,
  `openClosableAt`. `EngineEpochState.failed`, `EngineState.epochsFailed`.
- (breaking) `previewClearing(obligations, { maxParticipants, maxObligations, minAmount })`: `reason` is now a
  `ClearingRefusal` (ledger: `TooManyObligations`, `AmountTooSmall`; engine: `NoObligations`, `TooManyObligations`,
  `AmountOutOfRange`, `InvalidParty`, `TooManyParticipants`) with `refusedBy`. New `ENGINE_MAX_OBLIGATIONS`,
  `MAX_OBLIGATION_AMOUNT`.
- `diagnoseClearing` checks `ledger.vault()` and `vault.LEDGER()` against the engine, and the most recent closed epochs:
  a failed epoch and an epoch past its settlement deadline (`epoch-unwindable`) are warnings. Returns `ledger` and
  `recentEpochs`.
- Descriptions of register, close, deposit and withdraw explain the free/locked collateral model.

### Breaker

- New `prepareTransferOwnership` / `prepareAcceptOwnership` (controller) and `prepareProposeGuardian` /
  `prepareAcceptGuardian` (receiver): both handovers are two-step. New `preparePauseWatch` / `prepareResumeWatch`.
- New `getControllerState` (`owner`, `pendingOwner`), `ReceiverState.pendingGuardian`, `BreakerWatchState.active`,
  `getEmitterOwner` and `emitterOwnerAbi` (the demo emitters are owner-only).
- `diagnoseBreaker`: a paused watch is a warning; a pending guardian handover is info.

### Relay allowlist and limits

- The gate allows `release`; the settlement vault allows `deposit`, `withdraw`, `unwind`, `coverDebt` (no
  `coverShortfall`); the controller allows `trip`, `acceptOwnership`; receivers allow `acceptGuardian`. The proposing
  steps (`transferOwnership`, receiver `setGuardian`) stay off the relay.
- `LIMITS`: `no-delivery-ack` says the callback's proof is `Proven` and payout needs a release; `commit-before-event`
  describes the exact ordering; new `release-race` (from `reclaimAfter` a funded commitment can be reclaimed even after
  its proof landed).
- `monitorAll` metrics: `active` on watch tiles, `skippedPaused`, and for clearing `epochsFailed`, `openParticipants`,
  `unwindableEpochs`, `vaultBound`.

## 0.1.0 (unreleased)

First publishable version. Testnet only, unaudited.

### Packaging

- ESM (`dist/esm`) and CommonJS (`dist/cjs`) builds, each with its own `.d.ts`, declaration maps and source maps that
  resolve to the shipped `src/`. `exports` has `import` and `require` conditions with `types` first, plus
  `./package.json`.
- `viem` is a peer dependency (`^2.21.0`).
- `sideEffects: false`. Subpath entry points: `@wrackline/sdk/abis`, `/breaker`, `/clearing`, `/talos`, `/cleara`,
  `/errors`.
- `prepack` does a clean build; `prepublishOnly` builds, checks TSDoc coverage and runs the tests.

### Added

- `WracklineError` with stable codes, `isWracklineError`, `toJSONSafe`, `jsonReplacer`. `RelayRejected` is now a
  `WracklineError` (`RELAY_REJECTED`).
- Your own deployment: `Deployment`, `defineDeployment`, `resolveDeployment`, `rulesFor`, and a `{ deployments }`
  option on every function that reads infrastructure addresses, including `monitorAll`.
- `createClients({ transports, signal, onRequest })`: custom viem transports, cancellation, metering.
- `signal` option on `findWracklined`, `clearing.getEpochObligations`, `sendSignedTransaction`.
- `checkPreparedTarget`: is a prepared transaction's target (and an approval's spender) a known deployment.
- `previewClearing(obligations, { maxParticipants })` returns `ok`, `reason`, `participants`.
  `clearing.getEngineState` returns `maxParticipants`.
- `wrackline` namespace (the release slice, also exported flat), `SEVERITY_RANK`, `worstSeverity`, `isHealthy`,
  `DiagnosisBase`, `isChainKey`, `assertChainKey`, `CALLBACK_REQUEST_TOPIC`, `SendStatus`, `TxStatusResult`.

### Changed

- `getTransactionStatus` throws `READ_FAILED` when the node cannot be asked, instead of returning `not-found`.
  `sendSignedTransaction` reports `status: "unknown"` if every status read after a good broadcast failed.
- `cleara.getAuthorization` returns `NONE` only for `UnknownAuthorization`; other failures throw `READ_FAILED`.
- `inspectSignedTransaction` refuses high-s signatures, validates input before hashing (`txHash: "0x"` for non-hex),
  and returns `to` checksummed.
- `compileRules` throws `CONFIG_ERROR` for an overloaded bare function name and for duplicate (chain, address) rules.
- `decodeRevert` decodes every generated ABI's errors plus the OpenZeppelin ERC-20, SafeERC20, Ownable and
  ReentrancyGuard errors. The error ABI is built on first use.
- `previewClearing` / `netPositions` treat differently cased spellings of an address as one party.
- `verifyRun` picks the origin log the receipt's `eventId` names and checks the callback request's topics; a receipt
  that could not be read is reported as such.
- Validation errors are `WracklineError` (`INVALID_ARGUMENT`, `UNSUPPORTED_CHAIN`) instead of plain `Error`.
- `DEPLOYMENTS`, `CHAINS`, `CHAIN_BY_ID` and `TOPICS` are frozen.
- Every `PreparedTx.description` names amounts, tokens, spenders, recipients and the target contract.
- `Diagnosis.limits` is `typeof LIMITS`, like the other diagnoses.

### Removed

- The accidental re-exports of viem's `toFunctionSelector` and `PublicClient` type. Import them from `viem`.
