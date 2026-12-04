# Pre-audit runs

> The first live runs, 2026-12-03 to 2026-12-04, on the contracts from before the audit. Kept as history. Run E, the silent failure, is only here.

These runs used the **pre-audit** contracts, now retired (`PRE_AUDIT_DEPLOYMENTS` on
[Deployments](../reference/deployments.md#pre-audit)). Their gate paid inside the callback, so a single destination
transaction carried `Wracklined`; the current gate records a proof and a separate release pays. This SDK's ABIs don't
fit those contracts: use them only to check this record on an explorer. Transcribed from
[`docs/EVIDENCE.md`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/EVIDENCE.md).

> **Same operator.** Real origin code, freshly deployed, and not independent: one person controls Wrackline, Cleara and Talos. Testnet.

Addresses repeat across chains because the same deployer key sent the same nonce on each. They are different contracts
on different chains: for example the Talos token on Base Sepolia and the pre-audit watch on Lasna share
`0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271`.

## Run 1: real Cleara settlement releases a payout

| Hop | Chain | Transaction |
|---|---|---|
| Sponsor commits 1.50 test USDC, key = `obligationId` (before the event) | Base Sepolia | [`0x972a13cd…1e90`](https://sepolia.basescan.org/tx/0x972a13cdf77ca94a1bcbd5089be4438eede7a3d73f1dc14fb272e4091f2a1e90) |
| Real Cleara `SettlementExecuted`, block 12264948 | Ethereum Sepolia | [`0x062988f8…e846`](https://sepolia.etherscan.io/tx/0x062988f8f391fef28c6cc570558d0acd328042d941575ec189edc9ab4b3fe846) |
| `react()` on the watch (`Seen`, `Requested`), block 9877815 | Reactive Lasna | [`0x16bfade2…2b63`](https://lasna.reactscan.net/tx/0x16bfade2f68f097956593007c92285660daeb069675d0ad071dd70de7abc2b63) |
| Network delivery to the gate, `Wracklined`, block 67024789 | Base Sepolia | [`0x023c5f8a…627d`](https://sepolia.basescan.org/tx/0x023c5f8ab3dd4377b285b623115456dad7fd07875863f7ad60ee1862817a627d) |

The origin reported 340,000 at 18 decimals; the payout was 1,500,000 (1.50 at 6 decimals). The beneficiary's balance
went from 0 to 1,500,000. Origin to payout: under 15 seconds (the first poll).

## Run 2: real Talos recovery releases a payout

Initiate, dispatch, a forward effect (180 units of 300, fee 6), then a full unwind of the remaining 114, emitting
`SagaRecovered`.

| Hop | Chain | Transaction |
|---|---|---|
| Sponsor commits 2.00 test USDC, key = `sagaId` | Base Sepolia | [`0x114c30fd…58bd`](https://sepolia.basescan.org/tx/0x114c30fd608ef708c517a722e8b1ddd80af557dc9d18a69d41409505eca858bd) |
| Real Talos `SagaRecovered`, block 67025591 | Base Sepolia | [`0xd2cb4b9c…71d2`](https://sepolia.basescan.org/tx/0xd2cb4b9c98ffd749fea8f86aa3f3a02e2fa277453826c960e271524c980671d2) |
| `react()` on the watch, block 9877965 | Reactive Lasna | [`0x9e019557…2845`](https://lasna.reactscan.net/tx/0x9e0195572fb4a378f3b248401d3cdc11274bfa105bb31c21f8de0f98ccdd2845) |
| Network delivery to the gate, `Wracklined`, block 67025598 | Base Sepolia | [`0x73f2a27b…23e5`](https://sepolia.basescan.org/tx/0x73f2a27bec38d1fdf4231c9831e5c6fbe131cc62c6e5aa5f8bbf4fec056223e5) |

The origin reported 114,000,000 (the vault's returned amount); the payout was 2,000,000.

## Run D: reclaim, the only recovery when no event comes

A commitment keyed to a Cleara obligation that was never created, funded with the gate's one-hour minimum delay.

| Step | Chain | Transaction |
|---|---|---|
| Funded, 1,000,000 units, `reclaimAfter` 1796330859 | Base Sepolia | [`0x96dee190…2711`](https://sepolia.basescan.org/tx/0x96dee1901a3ce8bdc8c0c59ee92a94cbaad3b4bb9d478622fed8bd5124bf2711) |
| Reclaim, block 67045137, 34 seconds past the unlock | Base Sepolia | [`0xe050febe…282c`](https://sepolia.basescan.org/tx/0xe050febe2aa2a0a5b955eaf5090e64f85d6516dd1c75ce39e5fb6275b337282c) |

Read-only simulations against the live gate: reclaiming before the unlock reverted `ReclaimLocked(1796330859)`; the
beneficiary trying to reclaim reverted `NotSponsor`; a second reclaim reverted `NotFunded(…, 3)`.

## Run E: the silent failure, live

> **An unfunded watch went silent.** A second watch was deployed with **0 REACT** and bound to its own gate. Three real Cleara settlements went through the
> same adapter. The healthy watch from Runs 1 and 2 saw all three.

| What | Chain | Address or transaction |
|---|---|---|
| The unfunded watch ("watch2"), deployed | Reactive Lasna | [`0x0d4a049f…16d0`](https://lasna.reactscan.net/tx/0x0d4a049f812d0393d2184bd00c2c919bdf2da386ae67754fe8351fcdfb5b16d0) |
| Its gate ("gate2"), which trusts watch2 only | Base Sepolia | [`0x0119A8A24870Ce3C671233dC347458B10325340C`](https://sepolia.basescan.org/address/0x0119A8A24870Ce3C671233dC347458B10325340C) |
| Funding (`depositTo`, 1 REACT) | Reactive Lasna | [`0x6d1969f1…13d3`](https://lasna.reactscan.net/tx/0x6d1969f17dc32ccec86f8faec4c602e44ac63145f8a1bce18b8dbdf15edf13d3) |
| Event 2's stranded commitment, reclaimed by its sponsor | Base Sepolia | [`0x90e08cbf…6200`](https://sepolia.basescan.org/tx/0x90e08cbf0c06d0ad6c5092f74785cf1ceb7ea6ccbf7f842c0a3f852a693a6200) |

| # | Step | watch2 `seen` | watch2 debt (wei) | gate2 released | Result |
|---|---|---|---|---|---|
| 0 | Deployed with 0 REACT | 0 | 0 | 0 | Active, 3 subscriptions, 0 balance, 0 reserves |
| 1 | Event 1, commitment funded first | **1** | **18,833,400,000,000,000** | 1 | **Delivered**, payout 1,200,000. The watch ran, then owed the system contract |
| 2 | Event 2, commitment funded first | **1 (unchanged)** | 18,833,400,000,000,000 | **1 (unchanged)** | **Lost.** No revert, no event, no error. Watched for 2 minutes |
| 3 | `depositTo` 1 REACT | 1 | **0** | 1 | Debt cleared. Reserves 981,166,600,000,000,000: exactly 1 REACT minus the debt |
| 4 | 90 seconds after funding | 1 | 0 | 1 | **Event 2 was not replayed** |
| 5 | Event 3, commitment funded first | **2** | 0 | **2** | **Delivered**, payout 1,400,000. Recovery is forward only |
| 6 | Event 2's commitment | 2 | 0 | 2 | Reclaimed by its sponsor |

**The prediction was wrong, and the real behaviour is more dangerous.** The expectation was that an unfunded watch would
miss its first event. It didn't: with a balance of 0 it still received event 1, ran `react()`, and gate2 paid out. The
cost of that run (0.0188 REACT) became debt, and the debt blocked every later event. A watch funded just enough for one
event looks healthy until the second, and the failure leaves no trace beyond a debt figure and a counter that stopped.

What it shows:

- A watch in debt silently stops receiving events. The only signs are `seen` no longer rising while a healthy watch's
  does, and a non-zero `debt(address)` on the system contract.
- `depositTo(address)` repays the debt first and credits the rest to reserves, exactly.
- Recovery is forward only. A commitment tied to a missed event stays funded until its sponsor reclaims it.
- The cost per `react()` here was about 0.0154 REACT (reserves 981,166,600,000,000,000 down to 965,753,200,000,000,000
  across event 3).

What it does not show: that `script/preflight.sh health` would have flagged it (it reads debt, but wasn't run during the
failure); the gate-side failures (a gate in debt, a callback under 100,000 gas, a reverting recipient), which are covered
by the test harness only; and whether Reactive ever delivers missed events later. Nothing arrived in about 3 minutes
after funding, so assume not. Raw output for the two deliveries:
[`failure-event-1.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/failure-event-1.txt), [`failure-event-3.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/failure-event-3.txt).
Event 2 has none, because no destination transaction happened.

## Run F: the write path, through the shipped API binary

| Step | What happened |
|---|---|
| Start | `wrackline-api` on `127.0.0.1:28788`; `/healthz` reported `signs:false, holdsKeys:false, writes: enabled` |
| Prepare | `approve(gate, 0)` on the Talos demo USDC: a no-op by design that proves the path and moves nothing |
| Simulate | `POST /v1/transactions/simulate`: `ok:true, allowed:true`, gas estimate 26,523, nonce 26 |
| Sign | `cast mktx`, locally, with the deployer keystore. `mktx` never sends; the API never saw a key |
| Send | `POST /v1/transactions/send`: outcome `submitted`, status `success` ([`0x1c69cec8…7693`](https://sepolia.basescan.org/tx/0x1c69cec841125209964ec9d9591c437f9bc1e69aed7aa94078328c50176e7693), block 67067926) |
| Resend the same bytes | outcome `already-known`, same hash, `success`: idempotent |
| A forbidden transaction | The same key signed a plain 1 wei ETH send to `0x…dEaD`. The relay answered `refused: true` ("not an allowed contract"), and the deployer's nonce stayed at 27: it never reached the chain |

It sent a no-op approval, not a commit or a reclaim; those take the same code path and are covered by the relay tests.
The post-audit release in [Run 1b](post-audit.md#run-1b) went through the same path.

## Run G: cross-chain circuit breaker

Scope `keccak256("wrackline.vault.base")`.

| Hop | Chain | Transaction | Result |
|---|---|---|---|
| Decision (`trip`) | Ethereum Sepolia | [`0x582bf710…4113`](https://sepolia.etherscan.io/tx/0x582bf71001ef327b180c94094e647854a563aaad4ad4060b22503c937d8b4113) | `BreakerTripped` |
| `react()` fan-out | Reactive Lasna | [`0x22c039df…8193`](https://lasna.reactscan.net/tx/0x22c039dfd06576e30d790ced3d05d1444e4b5cd82bab0ec61b93449d8e758193) | `Seen` and `FreezeRequested` |
| Freeze delivered | Base Sepolia | [`0x31649a43…80f9`](https://sepolia.basescan.org/tx/0x31649a43e1daa9565713ed03adabd94bda86f920d6334d92ae50e97f07b480f9) | The vault frozen, within the first 15-second poll |

While frozen, `withdraw(1)` reverted `Frozen(…)` and `deposit(1)` still succeeded. `executeUnfreeze` before the 60-second
delay reverted `UnfreezeNotReady`; after it, the vault withdrew again. (The current contracts require at least 600
seconds.)

## Run H: automatic detection

Rule: per-event cap 1,000,000 (1 tUSDC), no cumulative cap.

| Hop | Chain | Transaction | Result |
|---|---|---|---|
| Metric event (`Withdrawal`, 2,000,000) | Ethereum Sepolia | [`0x7c70d613…c5fb`](https://sepolia.etherscan.io/tx/0x7c70d6131467511a78ffdb659f3fe6dceb8beec606f7ff00803981dac2a9c5fb) | Over the cap |
| `react()` auto-trip and fan-out | Reactive Lasna | [`0x1b5c0627…09e8`](https://lasna.reactscan.net/tx/0x1b5c062722f96c80c8e25c4a87a15f427cd79824c3e432672e9b673587f109e8) | `Seen`, `Tripped`, `FreezeRequested` |
| Freeze delivered | Base Sepolia | [`0x2ce101d9…07a2`](https://sepolia.basescan.org/tx/0x2ce101d99c0ce71594530c2609fee158865627440bb10d2dc8b18f97e3a007a2) | Vault frozen within the first 15-second poll |

Detection reacts after the metric event is mined: it contains what comes next, it doesn't prevent the triggering
transaction. That pre-audit detector was left latched and its vault frozen.

## Run I: reactive multilateral clearing

Three participants in a ring, each with 500 tUSDC deposited: A owes B 100, B owes C 80, C owes A 60.

| Hop | Chain | Transaction | Result |
|---|---|---|---|
| Register and close (epoch 0, count 3) | Base Sepolia | [`0x1741a400…df1b`](https://sepolia.basescan.org/tx/0x1741a400484c80f26ee5cde39ac7620834d8cf64cc6bade6870958710a53df1b) | The engine saw 3 obligations and the close |
| `react()`: net and settle request | Reactive Lasna | [`0xdc667663…bf99`](https://lasna.reactscan.net/tx/0xdc667663ff0e9f3dea518e7f83e7bfa14d4e5f986c05bd0744a24f0e102bbf99) | `EpochCleared(epoch 0, 3 obligations, 2 payments)` |
| Settlement applied | Base Sepolia | [`0xb60056c1…35dd`](https://sepolia.basescan.org/tx/0xb60056c1d788d4a19b2f625335e744bc784e69ebb423a2baa1fd776fe82735dd) | A→B 20, A→C 20 |

Final balances A 460, B 520, C 520 (from 500 each): the sum is unchanged at 1,500, every participant fully cleared, and
40 moved against 240 gross. That vault had a shortfall path; the current one locks collateral at registration
([Run Ib](post-audit.md#run-ib)).

## What the pre-audit runs established

| Claim | Established by |
|---|---|
| The watch's decoders work on logs the real contracts emit | Runs 1 and 2 |
| The real Reactive Network delivered the callback | `evidence.sh`'s "delivered through the callback proxy" row: the destination transaction went to the proxy `0x476F…3585` calling `deliverCallback(uint8,bytes)`, sent by Reactive's relayer, with the 400,000 gas the watch requested |
| The gate paid the right beneficiary, once, the committed amount | the state-delta row, and `releasedCount` = 2 |
| The payout is not the origin amount | the "origin amount reported" rows |
| Real cost | about 0.017 REACT per `react()`; about 163,000 gas per callback |
