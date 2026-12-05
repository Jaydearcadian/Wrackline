# Breaker contracts

> GuardianController, BreakerWatch, DetectionWatch, BreakerReceiver and the FreezableVault demo. Functions, events and errors from the generated ABIs.

How they fit together is on [How freeze works](../../learn/freeze.md). Addresses:
[decision](../deployments.md#breaker) and [detection](../deployments.md#detection).

## GuardianController

Sepolia. A guardian calls `trip(scope, reason)`, which emits `BreakerTripped`. Ownership moves in two steps:
`transferOwnership(next)` only sets `pendingOwner`; `acceptOwnership()` from `next` makes it the owner, revokes the
previous owner's guardian role and makes the new owner a guardian. Other guardians are managed with
`setGuardian(g, bool)`.

Generated from `guardianControllerAbi` in [`packages/sdk/src/abis.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/abis.ts) at [`4cf4186`](https://github.com/Jaydearcadian/Wrackline/tree/4cf41867ad36a004b363285269637ba11d7997ee).

**Constructor:** `constructor(address owner_)`.

**Functions (9)**

| Function | Mutability | Returns |
|---|---|---|
| `acceptOwnership()` | nonpayable |   |
| `GLOBAL_SCOPE()` | view | `bytes32` |
| `isGuardian(address)` | view | `bool` |
| `owner()` | view | `address` |
| `pendingOwner()` | view | `address` |
| `setGuardian(address guardian, bool enabled)` | nonpayable |   |
| `transferOwnership(address next)` | nonpayable |   |
| `trip(bytes32 scope, string reason)` | nonpayable |   |
| `tripCount(bytes32)` | view | `uint256` |

**Events (4)**

| Event |
|---|
| `BreakerTripped(bytes32 indexed scope, address indexed guardian, string reason)` |
| `GuardianSet(address indexed guardian, bool enabled)` |
| `OwnerChanged(address indexed previous, address indexed next)` |
| `OwnershipTransferStarted(address indexed previous, address indexed next)` |

**Errors (4)**

| Error |
|---|
| `NotGuardian(address caller)` |
| `NotOwner(address caller)` |
| `NotPendingOwner(address caller)` |
| `ZeroAddress()` |

## BreakerWatch

Lasna. Reacts to `BreakerTripped` from its controller and requests one freeze callback per destination.
`setDestinations` is called once. Owner-only `pause()` and `resume()`; while paused, nothing trips through it.

Generated from `breakerWatchAbi` in [`packages/sdk/src/abis.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/abis.ts) at [`4cf4186`](https://github.com/Jaydearcadian/Wrackline/tree/4cf41867ad36a004b363285269637ba11d7997ee).

**Constructor:** `constructor(uint256 originChainId, address controller, uint64 callbackGasLimit)` payable. Accepts plain ETH (`receive`).

**Functions (20)**

| Function | Mutability | Returns |
|---|---|---|
| `_SERVICE_PROVIDER()` | view | `address` |
| `active()` | view | `bool` |
| `CALLBACK_GAS_LIMIT()` | view | `uint64` |
| `CONTROLLER()` | view | `address` |
| `coverDebt()` | nonpayable |   |
| `destinationAt(uint256 index_)` | view | `Destination` |
| `destinationCount()` | view | `uint256` |
| `destinationsSet()` | view | `bool` |
| `MAX_DESTINATIONS()` | view | `uint256` |
| `MIN_CALLBACK_GAS()` | view | `uint64` |
| `ORIGIN_CHAIN_ID()` | view | `uint256` |
| `OWNER()` | view | `address` |
| `pause()` | nonpayable |   |
| `pay(uint256 amount_)` | nonpayable |   |
| `react(LogRecord log_)` | nonpayable |   |
| `requested()` | view | `uint256` |
| `resume()` | nonpayable |   |
| `seen()` | view | `uint256` |
| `setDestinations(Destination[] destinations)` | nonpayable |   |
| `skipped()` | view | `uint256` |

**Events (6)**

| Event |
|---|
| `Callback(uint256 indexed chainId_, address indexed contract_, uint64 indexed gasLimit_, bytes payload_)` |
| `DestinationsSet(uint256 count)` |
| `FreezeRequested(uint256 indexed count, bytes32 indexed scope, uint256 indexed destinationChainId, address receiver)` |
| `Seen(uint256 indexed count, bytes32 indexed scope, uint256 originChainId, uint256 originTxHash)` |
| `Skipped(uint256 originChainId, address emitter, uint256 topic0)` |
| `SubscriptionsChanged(bool active)` |

**Errors (9)**

| Error |
|---|
| `AlreadyPaused()` |
| `DestinationsAlreadySet()` |
| `DestinationsNotSet()` |
| `InsufficientFunds(uint256 required_, uint256 available_)` |
| `InvalidConfig()` |
| `NotAuthorized(address sender_, address provider_)` |
| `NotOwner(address caller)` |
| `NotPaused()` |
| `TransferFailed()` |

**Structs**

| Struct | Fields |
|---|---|
| `Destination` | `uint256 chainId, address receiver` |
| `LogRecord` | `uint256 chainId, address contractAddress, uint256 topic0, uint256 topic1, uint256 topic2, uint256 topic3, bytes data, uint256 blockNumber, uint256 opCode, uint256 blockHash, uint256 txHash, uint256 logIndex` |

## DetectionWatch

Lasna. Watches a metric event and trips on a per-event cap or a cumulative cap over a tumbling window (at most 365 days).
The rule is fixed at construction. After a trip it latches until the owner calls `rearm()`. Owner-only `pause()` and
`resume()`.

Generated from `detectionWatchAbi` in [`packages/sdk/src/abis.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/abis.ts) at [`4cf4186`](https://github.com/Jaydearcadian/Wrackline/tree/4cf41867ad36a004b363285269637ba11d7997ee).

**Constructor:** `constructor(uint256 originChainId, address metricEmitter, uint256 metricTopic0, bytes32 scope, Rule rule_, uint64 callbackGasLimit)` payable. Accepts plain ETH (`receive`).

**Functions (28)**

| Function | Mutability | Returns |
|---|---|---|
| `_SERVICE_PROVIDER()` | view | `address` |
| `active()` | view | `bool` |
| `CALLBACK_GAS_LIMIT()` | view | `uint64` |
| `coverDebt()` | nonpayable |   |
| `destinationAt(uint256 index_)` | view | `Destination` |
| `destinationCount()` | view | `uint256` |
| `destinationsSet()` | view | `bool` |
| `latched()` | view | `bool` |
| `MAX_DESTINATIONS()` | view | `uint256` |
| `MAX_WINDOW_SECONDS()` | view | `uint64` |
| `METRIC_EMITTER()` | view | `address` |
| `METRIC_TOPIC0()` | view | `uint256` |
| `MIN_CALLBACK_GAS()` | view | `uint64` |
| `ORIGIN_CHAIN_ID()` | view | `uint256` |
| `OWNER()` | view | `address` |
| `pause()` | nonpayable |   |
| `pay(uint256 amount_)` | nonpayable |   |
| `react(LogRecord log_)` | nonpayable |   |
| `rearm()` | nonpayable |   |
| `resume()` | nonpayable |   |
| `rule()` | view | `uint256 perEventCap, uint256 cumulativeCap, uint64 windowSeconds` |
| `SCOPE()` | view | `bytes32` |
| `seen()` | view | `uint256` |
| `setDestinations(Destination[] destinations)` | nonpayable |   |
| `skipped()` | view | `uint256` |
| `tripped()` | view | `uint256` |
| `windowStart()` | view | `uint64` |
| `windowSum()` | view | `uint256` |

**Events (8)**

| Event |
|---|
| `Callback(uint256 indexed chainId_, address indexed contract_, uint64 indexed gasLimit_, bytes payload_)` |
| `FreezeRequested(bytes32 indexed scope, uint256 indexed destinationChainId, address receiver)` |
| `Rearmed(address indexed by)` |
| `Seen(uint256 indexed count, uint256 amount, uint256 windowSum, uint256 originTxHash)` |
| `Skipped(uint256 originChainId, address emitter, uint256 topic0)` |
| `SubscriptionsChanged(bool active)` |
| `Tripped(bytes32 indexed scope, uint8 reasonCode, uint256 amount, uint256 windowSum, uint256 originTxHash)` |
| `WindowReset(uint64 windowStart)` |

**Errors (8)**

| Error |
|---|
| `AlreadyPaused()` |
| `InsufficientFunds(uint256 required_, uint256 available_)` |
| `InvalidConfig()` |
| `NotAuthorized(address sender_, address provider_)` |
| `NotLatched()` |
| `NotOwner(address caller)` |
| `NotPaused()` |
| `TransferFailed()` |

**Structs**

| Struct | Fields |
|---|---|
| `Destination` | `uint256 chainId, address receiver` |
| `LogRecord` | `uint256 chainId, address contractAddress, uint256 topic0, uint256 topic1, uint256 topic2, uint256 topic3, bytes data, uint256 blockNumber, uint256 opCode, uint256 blockHash, uint256 txHash, uint256 logIndex` |
| `Rule` | `uint256 perEventCap, uint256 cumulativeCap, uint64 windowSeconds` |

## BreakerReceiver

Base Sepolia (one per destination). Holds `frozen[scope]`; `bytes32(0)` is GLOBAL. `trip` is the callback entry
(callback-proxy only). Unfreezing is local: `requestUnfreeze`, then `executeUnfreeze` after the delay (600 seconds to 30
days), or `cancelUnfreeze`. The guardian moves in two steps: `setGuardian(next)`, then `acceptGuardian()`.

Generated from `breakerReceiverAbi` in [`packages/sdk/src/abis.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/abis.ts) at [`4cf4186`](https://github.com/Jaydearcadian/Wrackline/tree/4cf41867ad36a004b363285269637ba11d7997ee).

**Constructor:** `constructor(address callbackProxy_, address callbackSender_, address guardian_, uint64 unfreezeDelay_)` payable. Accepts plain ETH (`receive`).

**Functions (20)**

| Function | Mutability | Returns |
|---|---|---|
| `_CALLBACK_SENDER()` | view | `address` |
| `_SERVICE_PROVIDER()` | view | `address` |
| `acceptGuardian()` | nonpayable |   |
| `cancelUnfreeze(bytes32 scope)` | nonpayable |   |
| `coverDebt()` | nonpayable |   |
| `executeUnfreeze(bytes32 scope)` | nonpayable |   |
| `frozenInfo(bytes32 scope)` | view | `FrozenInfo` |
| `GLOBAL_SCOPE()` | view | `bytes32` |
| `guardian()` | view | `address` |
| `isFrozen(bytes32 scope)` | view | `bool` |
| `MAX_UNFREEZE_DELAY()` | view | `uint64` |
| `MIN_UNFREEZE_DELAY()` | view | `uint64` |
| `pay(uint256 amount_)` | nonpayable |   |
| `pendingGuardian()` | view | `address` |
| `requestUnfreeze(bytes32 scope)` | nonpayable |   |
| `setGuardian(address next)` | nonpayable |   |
| `trip(address rvmId_, bytes32 scope, uint256 originChainId, address originController, uint256 originTxHash)` | nonpayable |   |
| `tripsReceived()` | view | `uint256` |
| `UNFREEZE_DELAY()` | view | `uint64` |
| `unfreezeReadyAt(bytes32 scope)` | view | `uint64 readyAt` |

**Events (7)**

| Event |
|---|
| `AlreadyFrozen(bytes32 indexed scope)` |
| `Frozen(bytes32 indexed scope, uint256 originChainId, address originController, uint256 originTxHash)` |
| `GuardianChanged(address indexed previous, address indexed next)` |
| `GuardianTransferStarted(address indexed previous, address indexed next)` |
| `UnfreezeCancelled(bytes32 indexed scope)` |
| `UnfreezeRequested(bytes32 indexed scope, uint64 readyAt)` |
| `Unfrozen(bytes32 indexed scope)` |

**Errors (11)**

| Error |
|---|
| `CallbackNotAuthorized(address sender_, address expectedSender_)` |
| `InsufficientFunds(uint256 required_, uint256 available_)` |
| `InvalidDelay(uint64 delay)` |
| `NotAuthorized(address sender_, address provider_)` |
| `NotFrozen(bytes32 scope)` |
| `NotGuardian(address caller)` |
| `NotPendingGuardian(address caller)` |
| `NoUnfreezePending(bytes32 scope)` |
| `TransferFailed()` |
| `UnfreezeNotReady(bytes32 scope, uint64 readyAt)` |
| `ZeroAddress()` |

**Structs**

| Struct | Fields |
|---|---|
| `FrozenInfo` | `bool frozen, uint64 since, uint256 originChainId, address originController, uint256 originTxHash` |

## FreezableVault

Base Sepolia. The demo `Guardable` contract: `deposit` stays open while frozen, `withdraw` reverts `Frozen(scope)`. The
breaker passed to its constructor must be a deployed contract, and the token must have code. Deposit and withdraw share a
reentrancy lock.

Generated from `freezableVaultAbi` in [`packages/sdk/src/abis.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/abis.ts) at [`4cf4186`](https://github.com/Jaydearcadian/Wrackline/tree/4cf41867ad36a004b363285269637ba11d7997ee).

**Constructor:** `constructor(address breaker_, bytes32 scope_, address token_)`.

**Functions (7)**

| Function | Mutability | Returns |
|---|---|---|
| `balanceOf(address)` | view | `uint256` |
| `BREAKER()` | view | `address` |
| `BREAKER_SCOPE()` | view | `bytes32` |
| `deposit(uint256 amount)` | nonpayable |   |
| `frozen()` | view | `bool` |
| `TOKEN()` | view | `address` |
| `withdraw(uint256 amount)` | nonpayable |   |

**Events (2)**

| Event |
|---|
| `Deposited(address indexed account, address indexed token, uint256 amount)` |
| `Withdrawn(address indexed account, address indexed token, uint256 amount)` |

**Errors (7)**

| Error |
|---|
| `Frozen(bytes32 scope)` |
| `InsufficientBalance()` |
| `InvalidBreaker(address breaker)` |
| `Reentrancy()` |
| `TransferFailed()` |
| `ZeroAddress()` |
| `ZeroAmount()` |
