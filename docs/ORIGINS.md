# Origins

An origin is the contract whose event Wrackline's release watch hears. Wrackline ships its own two origins and a test
dollar, in [`src/origins/`](../src/origins/). They are demo contracts. One operator deployed them and drives them.

## The contracts

**`TestUSD`** ([source](../src/origins/TestUSD.sol)). An ERC-20 with 6 decimals and symbol `tUSD`. Anyone can mint, up
to 10,000 tUSD per call. It has no owner and no value. One copy lives on each chain. The Ethereum Sepolia copy is what
settlements pay in. The Base Sepolia copy pays every Wrackline payout, holds the breaker and detection vault deposits,
and settles clearing epochs.

**`SettlementDesk`** on Ethereum Sepolia ([source](../src/origins/SettlementDesk.sol)). A debtor settles an obligation
by paying its creditor through the desk with `settle(label, creditor, token, amount)`. The desk moves the tokens, then
emits:

```solidity
event SettlementExecuted(
    bytes32 indexed obligationId, address indexed debtor, address indexed creditor, address token, uint256 amount
);
```

Each obligation id settles once (`AlreadySettled`). Fee-on-transfer tokens are refused.

**`SagaDesk`** on Base Sepolia ([source](../src/origins/SagaDesk.sol)). An agent opens a saga with
`open(label, token, amount, timeout)`, which escrows the tokens for at most 30 days. The saga ends one of three ways:

| Call | Escrow goes to | Event | Watched |
|---|---|---|---|
| `complete(sagaId, recipient)` | the recipient | `SagaCompleted` | no |
| `recover(sagaId, reason)` | the agent | `SagaRecovered(bytes32 indexed sagaId, address indexed agent, uint256 amount, string reason)` | yes |
| `rollBack(sagaId, reason)` | the agent | `SagaRolledBack(bytes32 indexed sagaId, address indexed agent, uint256 amount, string reason)` | yes |

Only the agent can end its saga, with one exception: after the deadline anyone may roll it back, so an escrow cannot be
stuck.

## Ids, and what they bind

```
obligationId = keccak256(abi.encode(chainId, desk, debtor, creditor, token, label))  // SettlementDesk.obligationIdOf(debtor, creditor, token, label)
sagaId       = keccak256(abi.encode(chainId, desk, agent, label))                    // SagaDesk.sagaIdOf(agent, label)
```

The desk computes the id from `msg.sender` and the settlement's own creditor and token. So only the debtor can produce a
`SettlementExecuted` for its obligation, and only by paying that creditor in that token: a settlement to anyone else, or
in another token, carries a different id and releases nothing (audit O-01, fixed in release stack v2). A payout's
`minOriginAmount` is then in the token the sponsor named. Only the agent can open the saga that later emits
`SagaRecovered` or `SagaRolledBack`. Nobody can emit an event for someone else's obligation or saga.

The id is topic1 of the event. A sponsor uses it as the `KEY` of a gate commitment. Compute it before the event with
`obligationIdOf` or `sagaIdOf` on the desk, the SDK (`obligationIdOf`, `sagaIdOf`), or `CREDITOR=0x… script/drive.sh ids <label>`.

| Event | topic0 |
|---|---|
| `SettlementExecuted` | `0xba820109c51e163633ba6476d6ad7b6eb0c448fa2d5aa6e60da4f4d1d120d2b0` |
| `SagaRecovered` | `0x0f94649b9b4367096beb79b587e2a042b7a0497d63d0a4d0abf04b483b9e04a0` |
| `SagaRolledBack` | `0x625b63217b89beb8b9ddf01a63ef73f3febaa093453b1ac64399e340ba6d8796` |

Both saga events carry the same `sagaId`. A commitment that should pay on one outcome only names that event's topic0
as its `requiredTopic0` (audit C-13). With 0, either outcome releases it.
[`src/libraries/OriginEvents.sol`](../src/libraries/OriginEvents.sol) holds these constants, and
`test/OriginEvents.t.sol` re-derives each one from its signature.

## What a payout trusts

Binding an id to the debtor or agent stops strangers. It does not stop the debtor or agent itself:

- **Settlement (audit O-01, fixed).** The id covers the debtor, the creditor, the token and the label, so a fake
  settlement (a token the debtor made, paid to an account it owns) carries another id and releases nothing. Run
  fake-settlement-f1 sent one on-chain: the gate recorded its proof and refused the release with `WrongKey`; the real
  settlement then released the payout. What remains is the debtor's choice of when, or whether, to settle.
- **Saga (O-02, by design).** The agent alone decides whether its saga is recovered, rolled back or completed. A payout
  committed to an outcome trusts the agent's report of it.

## Current addresses (deployed 2026-12-05)

| Contract | Chain | Address |
|---|---|---|
| `TestUSD` | Ethereum Sepolia (11155111) | `0x0b2B5c9879590a7c36bdeA95C51900B4F86840EE` |
| `SettlementDesk` (v2, audit O-01) | Ethereum Sepolia (11155111) | `0x2e8Df9faa9Ba703fa63fCF055c53E36105718376` |
| `SettlementDesk` (v1, retired: ids bound only debtor and label) | Ethereum Sepolia (11155111) | `0x77564e496aA2a2fAD35851D6fb7c9F1160b3b637` |
| `TestUSD` | Base Sepolia (84532) | `0x0CDBe0EAAAfA57EB60Fb3F1a3A5eF82B080bCF38` |
| `SagaDesk` | Base Sepolia (84532) | `0xBBf2367212A3F9AD0E402343EF2394FcA5a468EF` |

Deployer `0xE2959B9FE3a896545e0e19b254fd42C4f63AbF6e`. Recorded in
[`deployments/origins.env`](../deployments/origins.env) and in the SDK as `DEPLOYMENTS.live.sepolia` and
`DEPLOYMENTS.live.baseSepolia`.

## Driving them

[`script/drive.sh`](../script/drive.sh) signs with a Foundry keystore (`ACCOUNT`, default `wrackline`, and
`PASSWORD_FILE`). The deployer is the debtor and the agent. Amounts are TestUSD base units; the default is 1000000
(1 tUSD).

```bash
script/drive.sh deploy-origins                       # TestUSD + SettlementDesk on Sepolia, TestUSD + SagaDesk on Base Sepolia
script/drive.sh ids       my-label                   # the obligation id and saga id the deployer gets for my-label
CREDITOR=0x... script/drive.sh settle my-label 1000000   # mint, approve, settle: emits SettlementExecuted (id binds CREDITOR and TestUSD)
script/drive.sh saga-open my-label 1000000           # mint, approve, open (SAGA_TIMEOUT, default 86400 s)
script/drive.sh saga-end  my-label recovered         # or rolledback: emits SagaRecovered or SagaRolledBack
script/drive.sh status                               # recorded addresses and their code sizes
```

Before it signs, the script checks the RPC's chain id and that the target has code. `deploy-origins` refuses to
overwrite recorded origins unless `FORCE=1`. [`script/DeployOrigins.s.sol`](../script/DeployOrigins.s.sol) deploys the
same contracts with `forge script`, one chain per run. The origins are immutable in the watch, so deploy them first.

## The mock origin

`WracklineEmitter` ([source](../src/harness/WracklineEmitter.sol)) emits the same `SettlementExecuted` signature and
settles nothing. Only its deployer can emit. It always gets its own watch and gate (`ORIGIN_MODE=mock`). Any evidence
that uses it must say **MOCK ORIGIN**; `script/evidence.sh` decides that label from the chain. No run in
[EVIDENCE.md](EVIDENCE.md) used it.

## The earlier origin contracts

The first live runs, on 2026-12-03 and 2026-12-04, used earlier origin contracts that Wrackline did not write. The same
operator deployed them. They emitted a different `SettlementExecuted` shape (topic0
`0xd06c6eeb166f822ee6f48c5e36bd18923d0b6ce76b09affc5c5c21cf5b132752`), so the watches of that period cannot be used
with the current SDK. The first settlement origin was `0x52Ee91dF05783B31d5a12a8636C350499FAb4316` on Ethereum Sepolia,
paying in an 18-decimal token at `0x705c29c04322C65a3F3DB742abf85d3288136b94`. The first saga origin was
`0x3E371D82d91c9919A41d3e371eDF711acF207EFe` on Base Sepolia, with a 6-decimal token at
`0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271` that also paid those runs' payouts. The runs that used them are in the
History section of [EVIDENCE.md](EVIDENCE.md). Their addresses and transactions are in
[`docs/evidence/history/`](evidence/history/).
