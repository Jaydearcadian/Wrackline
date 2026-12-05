# SDK changelog

> What changed in @wrackline/sdk, from its CHANGELOG.md.

Generated from [`packages/sdk/CHANGELOG.md`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/CHANGELOG.md) at [`76cd8e2`](https://github.com/Jaydearcadian/Wrackline/tree/76cd8e2bbb2164bd1984a449b2588cd4160e5780) (devtools-webapp, 2026-12-05).

All notable changes to `@wrackline/sdk`. Semver within 0.x: a minor version may change the API, a patch version does
not. The recorded deployment addresses (`DEPLOYMENTS`) are data: a redeploy ships as a minor version, and its entry
lists the changed addresses.

## Unreleased: native origins (2026-12-05)

Wrackline now ships its own origin contracts (`SettlementDesk` on Ethereum Sepolia, `SagaDesk` on Base Sepolia) and
`TestUSD` (6 decimals) on both chains. The earlier origin contracts are no longer watched, and the SDK slices for them
are gone. Every stack was redeployed on these origins. Breaking changes are marked (breaking).

### Origins

- (breaking) New `settlement` namespace: `labelBytes`, `obligationIdOf`, `getObligation`, `prepareApproveSettlement`,
  `prepareSettle`. `obligationIdOf({ desk, debtor, label, chainId? })` equals `SettlementDesk.obligationIdOf`:
  keccak256(abi.encode(chainId, desk, debtor, label)), so only that debtor can produce the event.
- (breaking) New `saga` namespace: `sagaIdOf`, `getSaga`, `SAGA_STATUS`, `prepareApproveSaga`, `prepareOpenSaga`,
  `prepareRecoverSaga`, `prepareRollBackSaga`. `sagaIdOf({ desk, agent, label, chainId? })` equals
  `SagaDesk.sagaIdOf`. `getSaga` returns `status`, `emitted` (`SagaRecovered`, `SagaRolledBack` or null), `agent`,
  `token`, `amount` and `deadline`, and throws `READ_FAILED` when the read fails.
- `obligationIdOf`, `sagaIdOf` and `labelBytes` are also exported at the root. A label is UTF-8, at most 31 bytes,
  right-padded to bytes32; a longer or empty label throws `INVALID_ARGUMENT`.
- (breaking) The two earlier origin namespaces, their label-to-key helpers, the settlement-authorization signing helpers
  and their ABIs are removed. The SDK no longer has any signing helper.
- (breaking) `TOPICS` and `EVENT_SIGNATURES` have `settlementExecuted` (now
  `SettlementExecuted(bytes32,address,address,address,uint256)`), `sagaRecovered` and `sagaRolledBack`. The earlier
  origin keys, including the unwatched partial-unwind event, are removed. `WATCHED_ORIGIN_TOPICS` lists the three new
  topics.
- New ABIs: `settlementDeskAbi`, `sagaDeskAbi`, `testUsdAbi`.
- `verifyRun` labels an origin `REAL ORIGIN` when its emitter is the recorded `SettlementDesk` or `SagaDesk`.

### Deployments (redeployed 2026-12-05)

- (breaking) `DEPLOYMENTS.recordedAt` is `"2026-12-05"`. `live.sepolia` is `{ testUsd, settlementDesk }`,
  `live.baseSepolia` is `{ testUsd, sagaDesk, gate }`, and `live.gateDeployedAtBlock` (67680558) is new. The earlier
  origin and token keys of `live` are removed.
  - `live`: gate `0x116F…9B07` -> `0xFebD…7BC5`; watch `0x5374…28a2` -> `0x6E64…6187`. TestUSD `0x0b2B…40EE`
    (Sepolia) and `0x0CDB…CF38` (Base Sepolia); SettlementDesk `0x7756…b637`; SagaDesk `0xBBf2…68EF`.
  - `breaker`: controller -> `0x8201…5693`, watch -> `0xA554…Edd6`, receiver -> `0x0458…8d01`, vault -> `0xBB54…1e31`;
    `scope` unchanged.
  - `detection`: emitter -> `0x4AF5…42Ad`, watch -> `0xe532…1Fc4`, receiver -> `0x8Df7…1D42`, vault -> `0x290f…Eb6d`;
    `scope` unchanged.
  - `clearing`: ledger -> `0x1954…4A0D`, vault -> `0xB431…004E`, engine -> `0x85f3…0Fc8` (on Lasna; the same address
    was the pre-audit breaker vault on Base Sepolia); `ledgerDeployedAtBlock` -> `67681831`.
- (breaking) `RETIRED_DEPLOYMENTS` replaces `PRE_AUDIT_DEPLOYMENTS`. It holds `postAudit` (2026-12-04) and `preAudit`
  (2026-12-03). Do not drive either with this SDK.
- The relay's default allowlist covers `approve` and `mint` on both TestUSD copies (the faucet; no other contract's mint
  is allowed), `settle` on the SettlementDesk, and `open`, `complete`, `recover` and `rollBack` on the SagaDesk.

### Audit O-01: release stack v2 (2026-12-05)

- (breaking) `obligationIdOf({ desk, debtor, creditor, token, label, chainId? })`: the id is
  keccak256(abi.encode(chainId, desk, debtor, creditor, token, label)), equal to the new
  `SettlementDesk.obligationIdOf(debtor, creditor, token, label)`. A settlement to another creditor or in another token
  carries another id and releases nothing. Missing `creditor` or `token` throws `INVALID_ARGUMENT`.
- (breaking) `DEPLOYMENTS.live`: SettlementDesk `0x7756…b637` -> `0x2e8D…8376`, watch `0x6E64…6187` -> `0x1D78…382d`,
  gate `0xFebD…7BC5` -> `0x0194…d183`, `gateDeployedAtBlock` -> `67730074`. SagaDesk and both TestUSD copies unchanged.
- `RETIRED_DEPLOYMENTS.nativeV1` holds the v1 desk, watch and gate.
- MCP and API: `wrackline_get_commitment` (origin `settlement`) and `settlement_get_obligation` take `creditor` and an
  optional `token` to derive the id.

### Playground breaker

- `DEPLOYMENTS.playground`: a separate breaker stack anyone can use. `breaker.getPlaygroundState`,
  `breaker.preparePlaygroundTrip` (PlaygroundTripper, 300 s cooldown, one scope) and `breaker.preparePlaygroundUnfreeze`
  (`request` or `execute`, through PlaygroundGuardian and the receiver's 600 s timelock). New ABIs
  `playgroundTripperAbi` and `playgroundGuardianAbi`. The relay allows exactly these steps on the helpers.

### Test funds

- New at the root: `prepareMintTestUsd({ chain, token, to, amount })` (the faucet, 1 to `TEST_USD_MAX_MINT` base
  units), `getTestUsdBalance`, `formatTestUsd`, `TEST_USD_DECIMALS` and `TEST_USD_MAX_MINT`.
- New in `saga`: `prepareCompleteSaga(desk, sagaId, recipient)`. `SagaCompleted` is not watched, so it releases nothing.

### MCP server and API (same repository)

- `saga_get` and `settlement_get_obligation` replace the two earlier origin tools; `GET /v1/origins/saga` and
  `GET /v1/origins/obligation` replace their routes.
- `wrackline_get_commitment` and `GET /v1/commitment` take `origin=settlement|saga`, `label`, `party` (the debtor or
  agent) and `sponsor`. `requiredTopic0` names are `sagaRecovered`, `sagaRolledBack`, `settlementExecuted` or `any`.

## Unreleased: contract audit fixes

0.1.0 has not been published, so these changes ship in the first published version; "breaking" is relative to the
0.1.0 entry below. Follows the contract changes of the 2026-12 audit (docs/audit/CONTRACT_CHANGES.md). Breaking
changes are marked (breaking).

### Deployments (redeployed 2026-12-04)

- (breaking) Every Wrackline contract was redeployed with the fixes, and `DEPLOYMENTS` names the new ones
  (`recordedAt: "2026-12-04"`; records in `deployments/*.env`). The earlier origin contracts did not change.
  - `live`: gate `0xab24…5D92` -> `0x116F…9B07`; watch (Lasna) `0x798f…a271` -> `0x5374…28a2`. The earlier saga origin's
    token on Base Sepolia is still `0x798f…a271`.
  - `breaker`: controller `0xcD2d…3482` -> `0xC8AA…C0Ee`, watch `0x4CAc…da77` -> `0x8de9…3D43`, receiver
    `0x39Cb…2b6D` -> `0xC1Ab…8799`, vault `0x85f3…0Fc8` -> `0x5f53…E757`; `scope` is now
    `keccak256("breaker.vault.base")` = `0x6206…9f40`.
  - `detection`: emitter `0xa321…888a` -> `0xDf3A…ee6D`, watch `0x0197…62Ee` -> `0x616e…B145`, receiver
    `0x9385…71cD` -> `0xE54B…DF2B`, vault `0x116e…e5B8` -> `0x797D…608e`; `scope` unchanged.
  - `clearing`: ledger `0x3fE7…43D5` -> `0xF004…A689`, vault `0x7AE9…b40d` -> `0x32FE…Ffdb`, engine `0xa250…cB3B` ->
    `0xcD2d…3482` (on Lasna; the same address was the pre-audit breaker controller on Sepolia);
    `ledgerDeployedAtBlock` `67177238` -> `67411278`.
- (breaking) `DEPLOYMENTS.failureDemo` is removed: its pre-audit gate and watch do not fit these ABIs. `monitorAll`
  therefore reports four components by default (no `wrackline-failure-demo`), and the relay's default allowlist no
  longer lists a failure-demo gate or watch. The optional `failureDemo` section of `Deployment` is still honoured for
  your own deployments.
- New `PRE_AUDIT_DEPLOYMENTS` (frozen): the contracts of the first live runs (2026-12-03, docs/EVIDENCE.md), kept so the
  evidence stays checkable. Do not drive them with this SDK.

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
- Audit R-01: the gate keeps a per-key list of proofs and refuses a `reclaim` while a proof that would release the
  commitment is recorded (`ReleasableByProof(commitmentId, eventId)`). New `getReleasingProof(clients, gate,
  commitmentId)` (one `releasingProofOf` read; `null` if none or not Funded). `findProof` asks the gate first and
  returns that proof without scanning logs (its `match.txHash` is then `0x` and `windows` 0); it falls back to the log
  walk when the gate names none or the read fails. `prepareReclaim` lists the new requirement. ABIs gain
  `proofsOfKey(bytes32)`, `releasingProofOf(bytes32)` and the `ReleasableByProof` error.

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
  describes the exact ordering; new `release-race`: leave time for delivery before `reclaimAfter`, because until the
  proof lands the sponsor can reclaim a funded commitment even if the origin event happened (once a releasing proof is
  on the gate, reclaim reverts, audit R-01).
- `monitorAll` metrics: `active` on watch tiles, `skippedPaused`, and for clearing `epochsFailed`, `openParticipants`,
  `unwindableEpochs`, `vaultBound`.

## 0.1.0 (unreleased)

First publishable version. Testnet only, unaudited.

### Packaging

- ESM (`dist/esm`) and CommonJS (`dist/cjs`) builds, each with its own `.d.ts`, declaration maps and source maps that
  resolve to the shipped `src/`. `exports` has `import` and `require` conditions with `types` first, plus
  `./package.json`.
- `viem` is a peer dependency (`^2.21.0`).
- `sideEffects: false`. Subpath entry points: `@wrackline/sdk/abis`, `/breaker`, `/clearing`, `/errors`, and one
  for each of the two earlier origin slices (removed in the native-origins entry above).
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
- The earlier settlement origin's `getAuthorization` returned `NONE` only for `UnknownAuthorization`; other failures
  threw `READ_FAILED`.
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
