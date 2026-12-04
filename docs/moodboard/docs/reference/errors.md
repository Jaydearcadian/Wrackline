# Errors

> SDK error codes, safe error classes, API error codes and every contract custom error.

Generated from [`packages/sdk/src/errors.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/errors.ts), [`packages/api/openapi.json`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/api/openapi.json), [`packages/sdk/src/abis.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/abis.ts) at [`3725f67`](https://github.com/Jaydearcadian/Wrackline/tree/3725f67aca107c2b218ce78dc92f2d83b28a3737) (devtools-webapp, 2026-12-04).

## WracklineError codes

Everything the SDK throws on purpose is a [`WracklineError`](sdk/types-errors.md#WracklineError) with one of these codes. Match on the code, never on the message.

| Code | Meaning |
|---|---|
| `INVALID_ARGUMENT` | the caller passed something malformed or out of range. |
| `UNSUPPORTED_CHAIN` | a chain id or chain key this SDK does not know. |
| `READ_FAILED` | a chain read failed (RPC error, timeout, or an unexpected revert). This is "could not read", never "does not exist". The underlying error is in `cause`. |
| `RELAY_REJECTED` | the relay policy refused a signed transaction ([`RelayRejected`](sdk/relay.md#RelayRejected)). |
| `BROADCAST_FAILED` | the node refused a broadcast for a reason other than "already known". |
| `NONCE_CONFLICT` | the node said "already known / nonce too low", but the transaction's hash is not known, so another transaction probably used the nonce. |
| `HASH_MISMATCH` | the node returned a different hash than the signed bytes hash to. |
| `ABORTED` | the caller's `AbortSignal` fired. |
| `DEADLINE_EXCEEDED` | a deadline set by the caller (for example a server's per-request deadline) passed. |
| `CONFIG_ERROR` | a configuration object (relay rules, deployments) is inconsistent. |

## describeError classes

[`describeError(e)`](sdk/types-errors.md#describeError) turns any error into a safe `{ code, message, untrusted? }`: no RPC URL, no request body, and revert text kept apart as untrusted. Its `code` is one of:

`upstream_http`, `upstream_timeout`, `upstream_rpc_error`, `contract_reverted`, `contract_no_data`, `invalid_argument`, `aborted`, `deadline_exceeded`, `upstream_error`, `error`.

The MCP server and the HTTP API use the same classes for the `reason` of an upstream failure.

## HTTP API error codes

`error.code` in an API error body is one of:

`invalid_input`, `invalid_json`, `unsupported_media_type`, `payload_too_large`, `writes_disabled`, `rate_limited`, `host_not_allowed`, `origin_not_allowed`, `upstream_error`, `deadline_exceeded`, `not_found`, `internal_error`.

See [HTTP API](../build/api.md#errors) for the status code of each.

## Contract custom errors

From the generated ABIs. A simulation (`simulateTransaction`, the `wrackline_simulate_transaction` tool, `POST /v1/transactions/simulate`) decodes a revert to one of these names and its arguments. What the release-stack errors mean in practice is in [How release works](../learn/release.md#when-release-or-reclaim-reverts).

### BreakerReceiver

`CallbackNotAuthorized(address sender_, address expectedSender_)` · `InsufficientFunds(uint256 required_, uint256 available_)` · `InvalidDelay(uint64 delay)` · `NotAuthorized(address sender_, address provider_)` · `NotFrozen(bytes32 scope)` · `NotGuardian(address caller)` · `NotPendingGuardian(address caller)` · `NoUnfreezePending(bytes32 scope)` · `TransferFailed()` · `UnfreezeNotReady(bytes32 scope, uint64 readyAt)` · `ZeroAddress()`

### BreakerWatch

`AlreadyPaused()` · `DestinationsAlreadySet()` · `DestinationsNotSet()` · `InsufficientFunds(uint256 required_, uint256 available_)` · `InvalidConfig()` · `NotAuthorized(address sender_, address provider_)` · `NotOwner(address caller)` · `NotPaused()` · `TransferFailed()`

### ClearaMockToken

`ERC20InsufficientAllowance(address spender, uint256 allowance, uint256 needed)` · `ERC20InsufficientBalance(address sender, uint256 balance, uint256 needed)` · `ERC20InvalidApprover(address approver)` · `ERC20InvalidReceiver(address receiver)` · `ERC20InvalidSender(address sender)` · `ERC20InvalidSpender(address spender)`

### ClearaSettlementAdapter

`AuthorizationAlreadyExists(bytes32 obligationId)` · `AuthorizationExpired(bytes32 obligationId, uint64 expiresAt)` · `ECDSAInvalidSignature()` · `ECDSAInvalidSignatureLength(uint256 length)` · `ECDSAInvalidSignatureS(bytes32 s)` · `InvalidAuthorization()` · `InvalidAuthorizationSignature()` · `InvalidAuthorizationState(bytes32 obligationId, uint8 status)` · `InvalidShortString()` · `InvalidTokenTransfer()` · `ResidualAlreadyBound(bytes32 residualId, bytes32 obligationId)` · `SafeERC20FailedOperation(address token)` · `SettlementAlreadyBound(bytes32 settlementId, bytes32 obligationId)` · `StringTooLong(string str)` · `UnauthorizedAuthorizationAdmin(address caller)` · `UnauthorizedDebtor(address caller, address debtor)` · `UnknownAuthorization(bytes32 obligationId)` · `UnsupportedToken(address token)`

### ClearingEngine

`AmountTooLarge()` · `InsufficientFunds(uint256 required_, uint256 available_)` · `InvalidConfig()` · `NotAuthorized(address sender_, address provider_)` · `TooManyParticipants()` · `TransferFailed()`

### DetectionWatch

`AlreadyPaused()` · `InsufficientFunds(uint256 required_, uint256 available_)` · `InvalidConfig()` · `NotAuthorized(address sender_, address provider_)` · `NotLatched()` · `NotOwner(address caller)` · `NotPaused()` · `TransferFailed()`

### FreezableVault

`Frozen(bytes32 scope)` · `InsufficientBalance()` · `InvalidBreaker(address breaker)` · `Reentrancy()` · `TransferFailed()` · `ZeroAddress()` · `ZeroAmount()`

### GuardianController

`NotGuardian(address caller)` · `NotOwner(address caller)` · `NotPendingOwner(address caller)` · `ZeroAddress()`

### ObligationLedger

`AmountTooLarge(uint256 amount)` · `AmountTooSmall(uint256 amount, uint256 minimum)` · `EpochFull()` · `InvalidConfig()` · `NotClearer(address caller)` · `NotDeployer(address caller)` · `NothingToClear()` · `SelfDebt()` · `TooManyParticipants()` · `VaultAlreadyBound(address vault)` · `VaultNotBound()` · `ZeroAmount()` · `ZeroParty()`

### SettlementVault

`AlreadyFinal(uint256 epoch)` · `CallbackNotAuthorized(address sender_, address expectedSender_)` · `EpochNotOpen(uint256 epoch)` · `InsufficientBalance()` · `InsufficientFunds(uint256 required_, uint256 available_)` · `InvalidConfig()` · `LengthMismatch()` · `NotAuthorized(address sender_, address provider_)` · `NotClosed(uint256 epoch)` · `NotLedger(address caller)` · `Reentrancy()` · `TokenCallFailed()` · `TooEarly(uint256 epoch, uint64 unwindableAt)` · `TransferFailed()` · `ZeroAddress()` · `ZeroAmount()`

### TalosSagaVault

`DeadlineNotExceeded()` · `EvidenceRequired()` · `ForwardEffectExceedsEscrow()` · `InvalidAmount()` · `InvalidRecipient()` · `InvalidRoute()` · `InvalidSagaState()` · `InvalidToken()` · `InvalidUnwindParams()` · `Reentrancy()` · `SagaAlreadyExists()` · `TransferFailed()` · `Unauthorized()` · `UnexpectedTokenAmount()`

### WracklineGate

`AlreadyCommitted(bytes32 commitmentId)` · `BelowMinimum(uint128 originAmount, uint128 minimum)` · `CallbackNotAuthorized(address sender_, address expectedSender_)` · `InsufficientFunds(uint256 required_, uint256 available_)` · `InvalidParams()` · `NotAuthorized(address sender_, address provider_)` · `NotFunded(bytes32 commitmentId, uint8 status)` · `NothingToClaim()` · `NotProven(bytes32 eventId)` · `NotSponsor(address caller, address sponsor)` · `ProvenBeforeCommit(bytes32 commitmentId, bytes32 eventId)` · `ReclaimLocked(uint64 reclaimAfter)` · `ReclaimTooSoon(uint64 reclaimAfter, uint64 minimum)` · `Reentrancy()` · `ReleasableByProof(bytes32 commitmentId, bytes32 eventId)` · `TokenTransferFailed()` · `TransferFailed()` · `WrongKey(bytes32 commitmentId, bytes32 eventId)` · `WrongOutcome(uint256 requiredTopic0, uint256 topic0)`

### WracklineWatch

`AlreadyPaused()` · `GateAlreadySet(address gate)` · `InsufficientFunds(uint256 required_, uint256 available_)` · `InvalidConfig()` · `NotAuthorized(address sender_, address provider_)` · `NotOwner(address caller)` · `NotPaused()` · `TransferFailed()`
