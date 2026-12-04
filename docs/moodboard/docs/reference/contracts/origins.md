# Origin contracts

> The owner's Cleara settlement adapter and Talos saga vault, with their test tokens. Unmodified code, deployed by the same operator who runs Wrackline.

> **Not independent.** These are the owner's unmodified Cleara and Talos contracts, built with their own compiler settings from pinned commits
> (`origins/vendor/MANIFEST.md`) and freshly deployed for this buildathon by the same operator who runs Wrackline. Runs
> against them show the pieces working together, not an unrelated party's event releasing a payout.

Addresses: [Deployments](../deployments.md#live). The watch subscribes to three of their events:

| Event | Contract | Chain | Key (`topic1`) |
|---|---|---|---|
| `SettlementExecuted` (V2, nine fields, three indexed topics) | Cleara `SettlementAdapterV2` | Ethereum Sepolia | `obligationId` |
| `SagaRecovered` | Talos `TalosSagaVault` | Base Sepolia | `sagaId` |
| `SagaRolledBack` | Talos `TalosSagaVault` | Base Sepolia | `sagaId` |

Talos also emits `SagaContained` for a partial unwind. Wrackline deliberately doesn't act on it: its amount is what is
still unresolved. A Talos full unwind emits `SagaRecovered` after a forward effect, or `SagaRolledBack` with none.

`cleara` in the SDK covers only this source-chain settlement adapter, not Cleara's clearing engine, which runs on
Creditcoin. The locally computed EIP-712 digest of an authorization equals the one the live adapter computes.

## Cleara SettlementAdapterV2

Generated from `clearaSettlementAdapterAbi` in [`packages/sdk/src/abis.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/abis.ts) at [`3725f67`](https://github.com/Jaydearcadian/Wrackline/tree/3725f67aca107c2b218ce78dc92f2d83b28a3737).

**Constructor:** `constructor(address authorizationAdmin_, address authorizationSigner_, address supportedToken_)`.

**Functions (14)**

| Function | Mutability | Returns |
|---|---|---|
| `authorizationAdmin()` | view | `address` |
| `authorizationDigest(bytes32 obligationId, bytes32 settlementId, bytes32 residualId, address debtor, address creditor, bytes32 assetClassId, address token, uint256 amount, uint64 expiresAt)` | view | `bytes32` |
| `authorizationSigner()` | view | `address` |
| `authorizeSettlement(bytes32 obligationId, bytes32 settlementId, bytes32 residualId, address debtor, address creditor, bytes32 assetClassId, address token, uint256 amount, uint64 expiresAt, bytes signature)` | nonpayable | `bytes32` |
| `cancelSettlement(bytes32 obligationId)` | nonpayable |   |
| `canExecute(bytes32 obligationId)` | view | `bool` |
| `eip712Domain()` | view | `bytes1 fields, string name, string version, uint256 chainId, address verifyingContract, bytes32 salt, uint256[] extensions` |
| `executeSettlement(bytes32 obligationId)` | nonpayable |   |
| `getAuthorization(bytes32 obligationId)` | view | `SettlementAuthorization authorization` |
| `obligationByResidualId(bytes32)` | view | `bytes32` |
| `obligationBySettlementId(bytes32)` | view | `bytes32` |
| `SETTLEMENT_AUTHORIZATION_TYPEHASH()` | view | `bytes32` |
| `supportedToken()` | view | `address` |
| `supportedTokenCodeHash()` | view | `bytes32` |

**Events (4)**

| Event |
|---|
| `EIP712DomainChanged()` |
| `SettlementAuthorizationCancelled(bytes32 indexed obligationId)` |
| `SettlementAuthorized(bytes32 indexed obligationId, bytes32 indexed settlementId, bytes32 indexed residualId, address debtor, address creditor, bytes32 assetClassId, address token, uint256 amount, uint64 expiresAt, address signer)` |
| `SettlementExecuted(bytes32 indexed obligationId, bytes32 indexed settlementId, bytes32 indexed residualId, address debtor, address creditor, bytes32 assetClassId, address token, uint256 amount, uint64 expiresAt)` |

**Errors (18)**

| Error |
|---|
| `AuthorizationAlreadyExists(bytes32 obligationId)` |
| `AuthorizationExpired(bytes32 obligationId, uint64 expiresAt)` |
| `ECDSAInvalidSignature()` |
| `ECDSAInvalidSignatureLength(uint256 length)` |
| `ECDSAInvalidSignatureS(bytes32 s)` |
| `InvalidAuthorization()` |
| `InvalidAuthorizationSignature()` |
| `InvalidAuthorizationState(bytes32 obligationId, uint8 status)` |
| `InvalidShortString()` |
| `InvalidTokenTransfer()` |
| `ResidualAlreadyBound(bytes32 residualId, bytes32 obligationId)` |
| `SafeERC20FailedOperation(address token)` |
| `SettlementAlreadyBound(bytes32 settlementId, bytes32 obligationId)` |
| `StringTooLong(string str)` |
| `UnauthorizedAuthorizationAdmin(address caller)` |
| `UnauthorizedDebtor(address caller, address debtor)` |
| `UnknownAuthorization(bytes32 obligationId)` |
| `UnsupportedToken(address token)` |

**Structs**

| Struct | Fields |
|---|---|
| `SettlementAuthorization` | `bytes32 obligationId, bytes32 settlementId, bytes32 residualId, address debtor, address creditor, bytes32 assetClassId, address token, uint256 amount, uint64 expiresAt, uint8 status` |

## Cleara MockERC20

18 decimals.

Generated from `clearaMockTokenAbi` in [`packages/sdk/src/abis.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/abis.ts) at [`3725f67`](https://github.com/Jaydearcadian/Wrackline/tree/3725f67aca107c2b218ce78dc92f2d83b28a3737).

**Constructor:** `constructor()`.

**Functions (10)**

| Function | Mutability | Returns |
|---|---|---|
| `allowance(address owner, address spender)` | view | `uint256` |
| `approve(address spender, uint256 value)` | nonpayable | `bool` |
| `balanceOf(address account)` | view | `uint256` |
| `decimals()` | view | `uint8` |
| `mint(address to, uint256 amount)` | nonpayable |   |
| `name()` | view | `string` |
| `symbol()` | view | `string` |
| `totalSupply()` | view | `uint256` |
| `transfer(address to, uint256 value)` | nonpayable | `bool` |
| `transferFrom(address from, address to, uint256 value)` | nonpayable | `bool` |

**Events (2)**

| Event |
|---|
| `Approval(address indexed owner, address indexed spender, uint256 value)` |
| `Transfer(address indexed from, address indexed to, uint256 value)` |

**Errors (6)**

| Error |
|---|
| `ERC20InsufficientAllowance(address spender, uint256 allowance, uint256 needed)` |
| `ERC20InsufficientBalance(address sender, uint256 balance, uint256 needed)` |
| `ERC20InvalidApprover(address approver)` |
| `ERC20InvalidReceiver(address receiver)` |
| `ERC20InvalidSender(address sender)` |
| `ERC20InvalidSpender(address spender)` |

## Talos TalosSagaVault

Generated from `talosSagaVaultAbi` in [`packages/sdk/src/abis.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/abis.ts) at [`3725f67`](https://github.com/Jaydearcadian/Wrackline/tree/3725f67aca107c2b218ce78dc92f2d83b28a3737).

**Constructor:** `constructor()`.

**Functions (16)**

| Function | Mutability | Returns |
|---|---|---|
| `confirmSaga(bytes32 sagaId, address marketVault)` | nonpayable |   |
| `dispatchSaga(bytes32 sagaId)` | nonpayable |   |
| `emergencyAgentWithdraw(bytes32 sagaId)` | nonpayable |   |
| `executeForwardEffect(bytes32 sagaId, uint256 forwardAmount, uint256 feeAmount, bytes32 evidenceHash)` | nonpayable |   |
| `getRecoveryCovenant(bytes32 sagaId)` | view | `bytes32 covenantId, bytes32 boundSagaId, address agent, address collateralToken, uint256 reservedAmount, uint256 maxCompensation, uint256 deadline, bytes32 recoveryRouteId, bytes32 routeCommitment` |
| `getSagaAccounting(bytes32 sagaId)` | view | `uint8 state, uint256 reservedAmount, uint256 remainingAmount, uint256 forwardEffect, uint256 validFees, uint256 deadline` |
| `getSagaRoutes(bytes32 sagaId)` | view | `address settlementRecipient, address forwardRecipient, address feeRecipient, bytes32 recoveryRouteId, bytes32 routeCommitment, bytes32 forwardEvidenceHash` |
| `getSagaState(bytes32 sagaId)` | view | `uint8 state, uint256 remainingAmount, uint256 deadline, address agent, address recoveryRecipient, bytes32 recoveryRouteId` |
| `initiateSaga(bytes32 sagaId, address token, uint256 amount, uint256 timeoutSeconds)` | nonpayable |   |
| `initiateSagaWithCovenant(bytes32 sagaId, bytes32 covenantId, address token, uint256 amount, uint256 timeoutSeconds, address settlementRecipient, address forwardRecipient, address feeRecipient)` | nonpayable |   |
| `initiateSagaWithRoutes(bytes32 sagaId, address token, uint256 amount, uint256 timeoutSeconds, address settlementRecipient, address forwardRecipient, address feeRecipient)` | nonpayable |   |
| `isRelayer(address)` | view | `bool` |
| `owner()` | view | `address` |
| `setRelayer(address relayer, bool enabled)` | nonpayable |   |
| `triggerRollback(bytes32 sagaId, bytes unwindParams, string faultReason)` | nonpayable |   |
| `triggerRollbackByCommittedRoute(bytes32 sagaId, uint256 deltaAmount, string faultReason)` | nonpayable |   |

**Events (10)**

| Event |
|---|
| `RecoveryCovenantCommitted(bytes32 indexed sagaId, bytes32 indexed covenantId, uint256 maxCompensation, uint256 deadline, bytes32 routeCommitment, bytes32 recoveryRouteId)` |
| `RelayerUpdated(address indexed relayer, bool enabled)` |
| `SagaConfirmed(bytes32 indexed sagaId, address indexed marketVault, uint256 amount)` |
| `SagaContained(bytes32 indexed sagaId, uint256 unresolvedAmount, string faultReason)` |
| `SagaDispatched(bytes32 indexed sagaId)` |
| `SagaEscrowed(bytes32 indexed sagaId, address indexed agent, uint256 amount, uint256 deadline, bytes32 recoveryRouteId)` |
| `SagaForwardEffect(bytes32 indexed sagaId, uint256 forwardAmount, uint256 feeAmount, uint256 remainingAmount, bytes32 evidenceHash)` |
| `SagaRecovered(bytes32 indexed sagaId, address indexed agent, uint256 amount, string faultReason)` |
| `SagaRolledBack(bytes32 indexed sagaId, address indexed agent, uint256 amount, string faultReason)` |
| `SagaRoutesCommitted(bytes32 indexed sagaId, address indexed settlementRecipient, address forwardRecipient, address feeRecipient, bytes32 routeCommitment)` |

**Errors (14)**

| Error |
|---|
| `DeadlineNotExceeded()` |
| `EvidenceRequired()` |
| `ForwardEffectExceedsEscrow()` |
| `InvalidAmount()` |
| `InvalidRecipient()` |
| `InvalidRoute()` |
| `InvalidSagaState()` |
| `InvalidToken()` |
| `InvalidUnwindParams()` |
| `Reentrancy()` |
| `SagaAlreadyExists()` |
| `TransferFailed()` |
| `Unauthorized()` |
| `UnexpectedTokenAmount()` |

## Talos TestUsdc

6 decimals, open mint. Also the payout token of the recorded release stack and the clearing token.

Generated from `talosTestUsdcAbi` in [`packages/sdk/src/abis.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/abis.ts) at [`3725f67`](https://github.com/Jaydearcadian/Wrackline/tree/3725f67aca107c2b218ce78dc92f2d83b28a3737).

**Functions (10)**

| Function | Mutability | Returns |
|---|---|---|
| `allowance(address, address)` | view | `uint256` |
| `approve(address spender, uint256 amount)` | nonpayable | `bool` |
| `balanceOf(address)` | view | `uint256` |
| `decimals()` | view | `uint8` |
| `mint(address to, uint256 amount)` | nonpayable |   |
| `name()` | view | `string` |
| `symbol()` | view | `string` |
| `totalSupply()` | view | `uint256` |
| `transfer(address to, uint256 amount)` | nonpayable | `bool` |
| `transferFrom(address from, address to, uint256 amount)` | nonpayable | `bool` |

**Events (2)**

| Event |
|---|
| `Approval(address indexed owner, address indexed spender, uint256 value)` |
| `Transfer(address indexed from, address indexed to, uint256 value)` |
