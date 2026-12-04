# Origins: what was verified, and what was not

There are two sets of origin contracts. **This page documents the pre-existing deployments** that were found on-chain
and inspected. A live run does not use them, because their operator keys are not held here. The live runs in
`docs/EVIDENCE.md` use **fresh deployments of the same, unmodified code**, built from the pinned sources in
`origins/vendor/MANIFEST.md`:

| | Pre-existing (inspected, not driven) | Fresh (driven, used in the live runs) |
|---|---|---|
| Cleara adapter, Sepolia | `0xD9cCCdDdFAf34b6F16dB33b934a03554813A7f6e` | `0x52Ee91dF05783B31d5a12a8636C350499FAb4316` |
| Talos vault, Base Sepolia | `0xF161e01Ff698b0ACF5A0471E0b058dF047E46294` | `0x3E371D82d91c9919A41d3e371eDF711acF207EFe` |

The built runtime sizes equal the pre-existing deployments' exactly (Cleara adapter 5,939 bytes, Talos vault 9,290),
which is evidence they came from this source. It is not byte-for-byte proof, because immutables change the bytecode.

Wrackline watches two real systems and one mock. This page records exactly what was checked on-chain, when, how to
re-check it, and what remains unverified. Re-run everything with `script/preflight.sh origins`.

Checks below were made on **2026-12-03** against public RPC endpoints.

## 1. Cleara `SettlementAdapterV2` (Ethereum Sepolia, chain 11155111)

| Fact | Value | How it was established |
|---|---|---|
| Address | `0xD9cCCdDdFAf34b6F16dB33b934a03554813A7f6e` | Listed in Cleara's `foundry/evidence/01-judge-path/REPORTED_EXTERNAL_RUN.md`, a file its own author marks `REPORT_ONLY` |
| Has code | 5,939 bytes | `cast code` |
| Event | `SettlementExecuted(bytes32 indexed obligationId, bytes32 indexed settlementId, bytes32 indexed residualId, address debtor, address creditor, bytes32 assetClassId, address token, uint256 amount, uint64 expiresAt)` | Cleara source `contracts/source/settlement/SettlementAdapterV2.sol` |
| `topic0` | `0xd06c6eeb166f822ee6f48c5e36bd18923d0b6ce76b09affc5c5c21cf5b132752` | Derived by `cast keccak`, then found inside the deployed runtime bytecode |
| Shape | LOG4 (three indexed), six static data words, `amount` at data byte offset 128 | Source, plus `test/OriginEvents.t.sol` against a compiler-emitted log |
| Supported token | `0xA98Aab287246b8484168Aa7538BE911FB45172F5`, **18 decimals**, symbol `mUSD` | `supportedToken()`, `decimals()` |
| Recent activity | **0** `SettlementExecuted` logs in the 50,000 blocks before the check | `cast logs` |
| `authorizationAdmin` | `0x04A9351c40748348f4a4e012d21b2Bd775a5d484` | `cast call` |
| `authorizationSigner` | `0x5ac98dc6f8408564645f36195aC0F9c5B1c0C0C8` | `cast call` |

**What drives the event.** `executeSettlement(obligationId)` may only be called by the authorization's `debtor`, and
only after the `authorizationSigner` has signed an EIP-712 authorization that someone submitted with
`authorizeSettlement`. Nothing in this sandbox holds those keys, so **a fresh real Cleara event can only be produced by
Cleara's operators.**

**Not verified:** that the pre-existing bytecode is byte-for-byte the V2 source (the event topic and the runtime size match), the
constructor arguments' provenance, and whether the operators intend to keep using this deployment. The address comes
from a report its author does not treat as independent evidence.

**Semantics that matter.** The event fires *after* the token transfer and reports the settled `amount`. It has no
separate "residual amount" field. It carries a `residualId` instead. Wrackline therefore treats it as "this obligation's
settlement executed", and keys the commitment on `obligationId` (topic1).

## 2. Talos `TalosSagaVault` (Base Sepolia, chain 84532)

| Fact | Value | How it was established |
|---|---|---|
| Address | `0xF161e01Ff698b0ACF5A0471E0b058dF047E46294` | Talos `docs/onchain-proof.md` |
| Has code | 9,290 bytes (matches the doc) | `cast code` |
| Owner | `0x8C0Da6F4B403A3456EF4A5b9A273C3F20d6C3A1E` | `cast call` |
| `SagaRecovered(bytes32 indexed sagaId, address indexed agent, uint256 amount, string faultReason)` | `topic0` `0x0f94649b9b4367096beb79b587e2a042b7a0497d63d0a4d0abf04b483b9e04a0` | In deployed bytecode |
| `SagaRolledBack(...)` same shape | `topic0` `0x625b63217b89beb8b9ddf01a63ef73f3febaa093453b1ac64399e340ba6d8796` | In deployed bytecode |
| Shape | LOG3, `amount` is the first data word | Source, and a real captured log |
| Payout token (demo) | `tUSDC` `0x6a6097Ef738C67373310Cc3EEBd867B9423750a3`, **6 decimals**, **open `mint`** | `decimals()`, source |
| Recent activity | 0 events in the 20,000 blocks before the check | `cast logs` |

**A real fixture.** Talos' recovery transaction `0xd80de353b8550a25e46baa6924d9901df5f1034b476e8b75b627b4831759729d`
(block 45,415,067, log index 48) emitted a real `SagaRecovered` log with amount **119,400,000** (119.4 tUSDC), matching
the `119.4M` figure in Talos' own proof document. It is embedded verbatim as a test fixture
(`test/utils/Origins.sol`, `RealTalosFixture`) and `script/evidence.sh` verifies it on-chain.

**Which event fires.** In `_triggerRollback`, a full unwind with no forward effect emits `SagaRolledBack`. A full unwind
after a forward effect emits `SagaRecovered`. A partial unwind emits `SagaContained`. Wrackline subscribes to the first
two and deliberately **not** to `SagaContained`: its only amount is the amount still *unresolved*, so releasing a payout
on it would be backwards. Both watched events carry the same `sagaId`, so a commitment that should pay only on recovery
names `SagaRecovered`'s topic0 as its `requiredTopic0` (audit C-13); with 0 either outcome releases it.

**What drives the event.** `triggerRollback` and `triggerRollbackByCommittedRoute` are `onlyRelayer`. A fresh Talos event
needs a relayer key held by Talos' operators.

## 3. The mock: `WracklineEmitter`

It emits the **same** Cleara V2 event signature so the watch's real decoder is exercised, and it settles nothing.
Only its deployer can call it (`OWNER()`, audit C-06): every event costs a watch a reactive transaction and a gate a
callback, so an open emitter let anyone drain them. It exists because a repeatable demo cannot depend on keys we do not
hold.

A mock origin always gets its **own** watch and gate (`ORIGIN_MODE=mock`). It is never configured in the same watch as
the real Cleara and Talos origins: the earlier `ORIGIN_MODE=both` was removed, and `DeployWatch` refuses any mode other
than `real` or `mock`.

> Any run, table row, screenshot or video that uses the mock as its origin must say **MOCK ORIGIN**.
> `script/evidence.sh --mock` prints that notice. Mock evidence proves the reactive loop and the gate. It does **not**
> prove Cleara or Talos integration.

## 4. Why a past event cannot simply be replayed

A reactive subscription sees logs produced after it is created. The captured Talos log is a historical fixture for
tests and for `evidence.sh`. It cannot be fed to a live watch.

## 5. Reactive infrastructure

| Item | Value | Source |
|---|---|---|
| System contract | `0x8888888888888888888888888888888888888888` on Lasna (5318007) and Mainnet (1597) | Reactive docs, confirmed on-chain |
| Callback proxy, Base Sepolia | `0x476F44b11F5C942c58f4c8E3d0300E5710743585` | Reactive "Origins & Destinations", confirmed to have code |
| Callback proxy, Ethereum Sepolia | `0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4` | same |
| Library | `reactive-lib-omni` v0.1.0 | pinned submodule |

Mainnets and testnets must not be mixed. Everything here is testnet.
