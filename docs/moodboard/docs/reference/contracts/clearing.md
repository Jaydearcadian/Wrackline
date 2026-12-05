# Clearing contracts

> ObligationLedger, ClearingEngine and SettlementVault. Functions, events and errors from the generated ABIs.

How they fit together is on [How net works](../../learn/net.md). Addresses:
[Deployments](../deployments.md#clearing).

## ObligationLedger

Base Sepolia, one per token. `register(creditor, amount)` is sent by the debtor and locks `amount` from the debtor's free
vault balance; it enforces `MIN_AMOUNT <= amount <= 2^128 − 1`, `MAX_OBLIGATIONS` per epoch and `MAX_PARTICIPANTS`.
`requestClearing()` closes the epoch: the clearer, or anyone once `openClosableAt()` has passed. `bindVault(vault)` is
one-shot and deployer-only, and checks `vault.LEDGER()` and `vault.TOKEN()`.

Generated from `obligationLedgerAbi` in [`packages/sdk/src/abis.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/abis.ts) at [`7b35758`](https://github.com/Jaydearcadian/Wrackline/tree/7b35758188ec1487bb7c055f7ae55c6d356f5ddb).

**Constructor:** `constructor(address token, address clearer, uint256 maxObligationsPerEpoch, uint256 maxParticipants, uint256 minAmount)`.

**Functions (19)**

| Function | Mutability | Returns |
|---|---|---|
| `bindVault(address vault_)` | nonpayable |   |
| `CLEARER()` | view | `address` |
| `DEPLOYER()` | view | `address` |
| `epoch()` | view | `uint256` |
| `isParticipant(uint256, address)` | view | `bool` |
| `MAX_AMOUNT()` | view | `uint256` |
| `MAX_OBLIGATIONS_LIMIT()` | view | `uint256` |
| `MAX_OBLIGATIONS_PER_EPOCH()` | view | `uint256` |
| `MAX_PARTICIPANTS()` | view | `uint256` |
| `MAX_PARTICIPANTS_LIMIT()` | view | `uint256` |
| `MIN_AMOUNT()` | view | `uint256` |
| `obligationCount(uint256)` | view | `uint256` |
| `openClosableAt()` | view | `uint256` |
| `openedAt(uint256)` | view | `uint64` |
| `participantCount(uint256)` | view | `uint256` |
| `register(address creditor, uint256 amount)` | nonpayable | `uint256 seq` |
| `requestClearing()` | nonpayable | `uint256 closedEpoch, uint256 count` |
| `TOKEN()` | view | `address` |
| `vault()` | view | `address` |

**Events (3)**

| Event |
|---|
| `ClearingRequested(uint256 indexed epoch, uint256 count)` |
| `ObligationRegistered(uint256 indexed epoch, uint256 indexed seq, address indexed debtor, address creditor, uint256 amount)` |
| `VaultBound(address indexed vault)` |

**Errors (13)**

| Error |
|---|
| `AmountTooLarge(uint256 amount)` |
| `AmountTooSmall(uint256 amount, uint256 minimum)` |
| `EpochFull()` |
| `InvalidConfig()` |
| `NotClearer(address caller)` |
| `NotDeployer(address caller)` |
| `NothingToClear()` |
| `SelfDebt()` |
| `TooManyParticipants()` |
| `VaultAlreadyBound(address vault)` |
| `VaultNotBound()` |
| `ZeroAmount()` |
| `ZeroParty()` |

## ClearingEngine

Lasna. Subscribes to `ObligationRegistered` and `ClearingRequested` on its one ledger. Stores obligations per
`(epoch, seq)` and ignores duplicates (`DuplicateObligation`). Clears an epoch once the close is seen and every seq below
the announced count is present, in an external self-call (`computePayments`) under try/catch. A failure marks it
`failed`, emits `EpochFailed`, and requests an empty settlement. Every finalised epoch requests exactly one callback.
`cleared(epoch)` means finalised; `failed(epoch)` tells a failed one apart.

Generated from `clearingEngineAbi` in [`packages/sdk/src/abis.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/abis.ts) at [`7b35758`](https://github.com/Jaydearcadian/Wrackline/tree/7b35758188ec1487bb7c055f7ae55c6d356f5ddb).

**Constructor:** `constructor(uint256 originChainId, address ledger, uint256 destinationChainId, address vault, uint64 callbackGasLimit, uint256 maxParticipants)` payable. Accepts plain ETH (`receive`).

**Functions (22)**

| Function | Mutability | Returns |
|---|---|---|
| `_SERVICE_PROVIDER()` | view | `address` |
| `announcedCount(uint256)` | view | `uint256` |
| `CALLBACK_GAS_LIMIT()` | view | `uint64` |
| `cleared(uint256)` | view | `bool` |
| `closeSeen(uint256)` | view | `bool` |
| `computePayments(Obligation[] obligations, uint256 maxParticipants)` | pure | `Payment[]` |
| `coverDebt()` | nonpayable |   |
| `DESTINATION_CHAIN_ID()` | view | `uint256` |
| `epochsCleared()` | view | `uint256` |
| `epochsFailed()` | view | `uint256` |
| `failed(uint256)` | view | `bool` |
| `LEDGER()` | view | `address` |
| `MAX_AMOUNT()` | view | `uint256` |
| `MAX_OBLIGATIONS()` | view | `uint256` |
| `MAX_PARTICIPANTS()` | view | `uint256` |
| `obligationAt(uint256 epoch, uint256 seq)` | view | `Stored` |
| `obligationsSeen(uint256 epoch)` | view | `uint256` |
| `ORIGIN_CHAIN_ID()` | view | `uint256` |
| `pay(uint256 amount_)` | nonpayable |   |
| `react(LogRecord log_)` | nonpayable |   |
| `seen()` | view | `uint256` |
| `VAULT()` | view | `address` |

**Events (8)**

| Event |
|---|
| `AlreadyCleared(uint256 indexed epoch)` |
| `Callback(uint256 indexed chainId_, address indexed contract_, uint64 indexed gasLimit_, bytes payload_)` |
| `ClearPending(uint256 indexed epoch, uint256 have, uint256 need)` |
| `DuplicateObligation(uint256 indexed epoch, uint256 indexed seq)` |
| `EpochCleared(uint256 indexed epoch, uint256 obligations, uint256 payments)` |
| `EpochFailed(uint256 indexed epoch, bytes reason)` |
| `ObligationRejected(uint256 indexed epoch, uint256 indexed seq, uint8 reason)` |
| `Seen(uint256 topic0, uint256 epoch)` |

**Errors (6)**

| Error |
|---|
| `AmountTooLarge()` |
| `InsufficientFunds(uint256 required_, uint256 available_)` |
| `InvalidConfig()` |
| `NotAuthorized(address sender_, address provider_)` |
| `TooManyParticipants()` |
| `TransferFailed()` |

**Structs**

| Struct | Fields |
|---|---|
| `LogRecord` | `uint256 chainId, address contractAddress, uint256 topic0, uint256 topic1, uint256 topic2, uint256 topic3, bytes data, uint256 blockNumber, uint256 opCode, uint256 blockHash, uint256 txHash, uint256 logIndex` |
| `Obligation` | `address debtor, address creditor, uint256 amount` |
| `Payment` | `address from, address to, uint256 amount` |
| `Stored` | `address debtor, bool present, bool rejected, address creditor, uint256 amount` |

## SettlementVault

Base Sepolia. Free balances (`deposit`, `withdraw`, `balanceOf`) and per-epoch locks (`lock`, `close`: ledger only).
`applyNetting` (the callback, callback-proxy only) pays from locks and returns every remaining lock; a payload that
asks a payer for more than it locked is rejected whole (`NettingRejected`). `unwind(epoch)` is open to anyone once
`unwindableAt(epoch)` has passed, and returns every lock. The settlement timeout is 600 seconds to 30 days.

Generated from `settlementVaultAbi` in [`packages/sdk/src/abis.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/abis.ts) at [`7b35758`](https://github.com/Jaydearcadian/Wrackline/tree/7b35758188ec1487bb7c055f7ae55c6d356f5ddb).

**Constructor:** `constructor(address callbackProxy_, address engine_, address token_, address ledger_, uint64 settlementTimeout_)` payable. Accepts plain ETH (`receive`).

**Functions (22)**

| Function | Mutability | Returns |
|---|---|---|
| `_CALLBACK_SENDER()` | view | `address` |
| `_SERVICE_PROVIDER()` | view | `address` |
| `applyNetting(address rvmId_, uint256 epoch, address[] from, address[] to, uint256[] amount)` | nonpayable |   |
| `balanceOf(address)` | view | `uint256` |
| `close(uint256 epoch)` | nonpayable |   |
| `closedAt(uint256 epoch)` | view | `uint64` |
| `coverDebt()` | nonpayable |   |
| `deposit(uint256 amount)` | nonpayable |   |
| `LEDGER()` | view | `address` |
| `lock(uint256 epoch, address account, uint256 amount)` | nonpayable |   |
| `lockedOf(uint256 epoch, address account)` | view | `uint256` |
| `lockersOf(uint256 epoch)` | view | `address[]` |
| `MAX_SETTLEMENT_TIMEOUT()` | view | `uint64` |
| `MIN_SETTLEMENT_TIMEOUT()` | view | `uint64` |
| `pay(uint256 amount_)` | nonpayable |   |
| `settled(uint256)` | view | `bool` |
| `SETTLEMENT_TIMEOUT()` | view | `uint64` |
| `TOKEN()` | view | `address` |
| `unwind(uint256 epoch)` | nonpayable |   |
| `unwindableAt(uint256 epoch)` | view | `uint64` |
| `unwound(uint256)` | view | `bool` |
| `withdraw(uint256 amount)` | nonpayable |   |

**Events (10)**

| Event |
|---|
| `AlreadySettled(uint256 indexed epoch)` |
| `Deposited(address indexed account, uint256 amount)` |
| `EpochClosed(uint256 indexed epoch, uint64 unwindableAt)` |
| `Locked(uint256 indexed epoch, address indexed account, uint256 amount)` |
| `Netted(uint256 indexed epoch, address indexed from, address indexed to, uint256 amount)` |
| `NettingRejected(uint256 indexed epoch)` |
| `Settled(uint256 indexed epoch, uint256 payments, uint256 unlocked)` |
| `Unlocked(uint256 indexed epoch, address indexed account, uint256 amount)` |
| `Unwound(uint256 indexed epoch, uint256 unlocked)` |
| `Withdrawn(address indexed account, uint256 amount)` |

**Errors (16)**

| Error |
|---|
| `AlreadyFinal(uint256 epoch)` |
| `CallbackNotAuthorized(address sender_, address expectedSender_)` |
| `EpochNotOpen(uint256 epoch)` |
| `InsufficientBalance()` |
| `InsufficientFunds(uint256 required_, uint256 available_)` |
| `InvalidConfig()` |
| `LengthMismatch()` |
| `NotAuthorized(address sender_, address provider_)` |
| `NotClosed(uint256 epoch)` |
| `NotLedger(address caller)` |
| `Reentrancy()` |
| `TokenCallFailed()` |
| `TooEarly(uint256 epoch, uint64 unwindableAt)` |
| `TransferFailed()` |
| `ZeroAddress()` |
| `ZeroAmount()` |
