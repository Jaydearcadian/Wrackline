# Origin contracts

> SettlementDesk on Ethereum Sepolia, SagaDesk on Base Sepolia and the TestUSD token. Wrackline's own demo origins, deployed and driven by one operator.

> **Not independent.** Wrackline wrote these contracts ([`src/origins/`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/src/origins/SettlementDesk.sol)) to produce real events for its
> live runs. One operator deployed them and drives them, the same one who runs Wrackline. Runs against them show the
> pieces working together on real networks. They do not show an unrelated party's event releasing a payout.

Addresses: [Deployments](../deployments.md#live). All were deployed on 2026-12-05. The watch subscribes to
three of their events:

| Event | Contract | Chain | Key (`topic1`) | topic0 |
|---|---|---|---|---|
| `SettlementExecuted` | `SettlementDesk` | Ethereum Sepolia | `obligationId` | `0xba820109…d2b0` |
| `SagaRecovered` | `SagaDesk` | Base Sepolia | `sagaId` | `0x0f94649b…04a0` |
| `SagaRolledBack` | `SagaDesk` | Base Sepolia | `sagaId` | `0x625b6321…8796` |

## Ids

```
obligationId = keccak256(abi.encode(chainId, desk, debtor, creditor, token, label))  // obligationIdOf(debtor, creditor, token, label)
sagaId       = keccak256(abi.encode(chainId, desk, agent, label))                    // sagaIdOf(agent, label)
```

The desk computes the id from `msg.sender` and the settlement's creditor and token. Only the debtor can emit a
`SettlementExecuted` for its obligation, and only by paying that creditor in that token. Only
the agent can open the saga that later emits `SagaRecovered` or `SagaRolledBack`. Nobody can emit an event for someone
else's obligation or saga, so nobody can release a payout committed to it.

A sponsor uses the id as the `KEY` of a gate commitment. Compute it before the event with `obligationIdOf` or
`sagaIdOf`, on the desk or in the SDK ([Origins and TestUSD](../sdk/origins.md)).

**Why the creditor and token are in the id (audit O-01, fixed).** The first native desk derived the id from the
debtor and the label only, and accepted any token, so a debtor could settle in a worthless token, paid to its own
second account, and still release the payouts committed to its obligation. Release stack v2 binds both: such a
settlement now carries another id. Run [fake-settlement-f1](../../evidence/native.md#v2) sent one on-chain; the gate
recorded its proof and refused the release with `WrongKey`. A saga's agent still decides its outcome alone (O-02, by
design).

Both saga events carry the same `sagaId`. A commitment that should pay on one outcome only names that event's topic0 as
its `requiredTopic0`. With 0, either outcome releases it.

## SettlementDesk

Ethereum Sepolia. A debtor settles an obligation by paying its creditor through the desk.

- `settle(label, creditor, token, amount)`: moves exactly `amount` from the sender to `creditor`, then emits
  `SettlementExecuted(obligationId, debtor, creditor, token, amount)`. The sender must have approved the desk first.
- Each obligation id settles once (`AlreadySettled`). A zero amount, a zero or self creditor, or a token without code
  reverts `InvalidSettlement`. Fee-on-transfer tokens revert `TransferFailed`.
- Views: `obligationIdOf(debtor, creditor, token, label)`, `settledAt(obligationId)`, `settlements`.

Generated from `settlementDeskAbi` in [`packages/sdk/src/abis.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/abis.ts) at [`623e692`](https://github.com/Jaydearcadian/Wrackline/tree/623e692ad4aafb62aadfead41bb7ac7e9f67974a).

**Functions (4)**

| Function | Mutability | Returns |
|---|---|---|
| `obligationIdOf(address debtor, address creditor, address token, bytes32 label)` | view | `bytes32` |
| `settle(bytes32 label, address creditor, address token, uint256 amount)` | nonpayable | `bytes32 obligationId` |
| `settledAt(bytes32 obligationId)` | view | `uint256 settledAt` |
| `settlements()` | view | `uint256` |

**Events (1)**

| Event |
|---|
| `SettlementExecuted(bytes32 indexed obligationId, address indexed debtor, address indexed creditor, address token, uint256 amount)` |

**Errors (3)**

| Error |
|---|
| `AlreadySettled(bytes32 obligationId)` |
| `InvalidSettlement()` |
| `TransferFailed()` |

## SagaDesk

Base Sepolia. An agent opens a saga with `open(label, token, amount, timeout)`, which escrows the tokens for at most
30 days (`MAX_TIMEOUT`). The saga ends one of three ways:

| Call | Escrow goes to | Event | Watched |
|---|---|---|---|
| `complete(sagaId, recipient)` | the recipient | `SagaCompleted` | no |
| `recover(sagaId, reason)` | the agent | `SagaRecovered(sagaId, agent, amount, reason)` | yes |
| `rollBack(sagaId, reason)` | the agent | `SagaRolledBack(sagaId, agent, amount, reason)` | yes |

Only the agent can end its saga (`NotAgent`). The one exception: after the deadline anyone may roll it back, so an
escrow cannot be stuck. A reason longer than 256 bytes reverts `ReasonTooLong`. Views: `sagaIdOf(agent, label)` and
`sagaOf(sagaId)`, which returns the agent, token, amount, deadline and status (None, Open, Completed, Recovered,
RolledBack).

Generated from `sagaDeskAbi` in [`packages/sdk/src/abis.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/abis.ts) at [`623e692`](https://github.com/Jaydearcadian/Wrackline/tree/623e692ad4aafb62aadfead41bb7ac7e9f67974a).

**Functions (7)**

| Function | Mutability | Returns |
|---|---|---|
| `complete(bytes32 sagaId, address recipient)` | nonpayable |   |
| `MAX_TIMEOUT()` | view | `uint64` |
| `open(bytes32 label, address token, uint128 amount, uint64 timeout)` | nonpayable | `bytes32 sagaId` |
| `recover(bytes32 sagaId, string reason)` | nonpayable |   |
| `rollBack(bytes32 sagaId, string reason)` | nonpayable |   |
| `sagaIdOf(address agent, bytes32 label)` | view | `bytes32` |
| `sagaOf(bytes32 sagaId)` | view | `Saga` |

**Events (4)**

| Event |
|---|
| `SagaCompleted(bytes32 indexed sagaId, address indexed recipient, uint256 amount)` |
| `SagaOpened(bytes32 indexed sagaId, address indexed agent, address token, uint256 amount, uint64 deadline)` |
| `SagaRecovered(bytes32 indexed sagaId, address indexed agent, uint256 amount, string reason)` |
| `SagaRolledBack(bytes32 indexed sagaId, address indexed agent, uint256 amount, string reason)` |

**Errors (6)**

| Error |
|---|
| `AlreadyOpened(bytes32 sagaId)` |
| `InvalidSaga()` |
| `NotAgent(address caller)` |
| `NotOpen(bytes32 sagaId)` |
| `ReasonTooLong()` |
| `TransferFailed()` |

**Structs**

| Struct | Fields |
|---|---|
| `Saga` | `address agent, address token, uint128 amount, uint64 deadline, uint8 status` |

## TestUSD

One contract, deployed once on each chain. An ERC-20 named "Wrackline Test USD", symbol `tUSD`, 6 decimals. Anyone can
mint, up to 10,000 tUSD per call (`MintTooLarge` above that). It has no owner and no value. The Ethereum Sepolia copy is
what settlements pay in. The Base Sepolia copy pays every Wrackline payout, holds the breaker and detection vault
deposits, and settles clearing epochs.

Generated from `testUsdAbi` in [`packages/sdk/src/abis.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/abis.ts) at [`623e692`](https://github.com/Jaydearcadian/Wrackline/tree/623e692ad4aafb62aadfead41bb7ac7e9f67974a).

**Functions (11)**

| Function | Mutability | Returns |
|---|---|---|
| `allowance(address owner, address spender)` | view | `uint256` |
| `approve(address spender, uint256 amount)` | nonpayable | `bool` |
| `balanceOf(address account)` | view | `uint256` |
| `decimals()` | view | `uint8` |
| `MAX_MINT()` | view | `uint256` |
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

**Errors (4)**

| Error |
|---|
| `InsufficientAllowance(uint256 allowance, uint256 needed)` |
| `InsufficientBalance(uint256 balance, uint256 needed)` |
| `MintTooLarge(uint256 amount, uint256 max)` |
| `ZeroAddress()` |

## The first origins

The runs of 2026-12-03 and 2026-12-04 used earlier origin contracts that Wrackline did not write. The same operator
deployed them. They emitted a different `SettlementExecuted` shape (topic0 `0xd06c6eeb…2752`), so the watches of that
period do not work with the current SDK.

| Contract | Chain | Address |
|---|---|---|
| the first settlement origin | Ethereum Sepolia | [`0x52Ee91dF…4316`](https://sepolia.etherscan.io/address/0x52Ee91dF05783B31d5a12a8636C350499FAb4316) |
| its token (18 decimals) | Ethereum Sepolia | [`0x705c29c0…6b94`](https://sepolia.etherscan.io/address/0x705c29c04322C65a3F3DB742abf85d3288136b94) |
| the first saga origin | Base Sepolia | [`0x3E371D82…7EFe`](https://sepolia.basescan.org/address/0x3E371D82d91c9919A41d3e371eDF711acF207EFe) |
| the first origins' test token (6 decimals, also the payout token of those runs) | Base Sepolia | [`0x798f07d2…a271`](https://sepolia.basescan.org/address/0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271) |

Their runs: [Post-audit runs](../../evidence/post-audit.md) and [Pre-audit runs](../../evidence/pre-audit.md).
