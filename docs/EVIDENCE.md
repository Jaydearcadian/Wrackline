# Evidence

Everything here was produced on **2026-12-03 to 2026-12-04 (UTC)** and read back from the chains by `script/evidence.sh`, which exits 0
only if every gating hop verifies. The unedited tool output is saved in `docs/evidence/` and reproduced below.
Re-run any run with the commands in the last section.

## What these runs are, and are not

- **Real origin code, fresh deployment.** The origins are the owner's `Cleara` and `Talos` contracts, **unmodified**,
  built with their own compiler settings from the pinned commits in `origins/vendor/MANIFEST.md`, and **freshly
  deployed by the same operator for this buildathon**. They are not the earlier deployments in `docs/ORIGINS.md`.
- **Not independent.** One person controls Wrackline, Cleara and Talos, and the same deployer key was the Cleara admin
  and debtor and the Talos agent, owner and relayer. These runs show that the pieces work together. They do not show an
  unrelated third party's settlement releasing a payout.
- **Not the mock.** No run below used `WracklineEmitter`. There is no mock run in this file.
- **Testnet.** Ethereum Sepolia, Base Sepolia, Reactive Lasna. Test tokens only. Not audited.

## Deployments

| Contract | Chain | Address | Deploy tx |
|---|---|---|---|
| Cleara `MockERC20` (18 decimals) | Ethereum Sepolia 11155111 | `0x705c29c04322C65a3F3DB742abf85d3288136b94` | `0xcac16f94daf24a318d57ba053008073179b40bc501f497e6a91ccab7d876a878` |
| Cleara `SettlementAdapterV2` | Ethereum Sepolia 11155111 | `0x52Ee91dF05783B31d5a12a8636C350499FAb4316` | `0xed07eb7d7a20be4ca51588d97a4cc55df6f8c9fd3ee3d92e38016c417b1fecc0` |
| Talos `TestUsdc` (6 decimals, also the payout token) | Base Sepolia 84532 | `0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271` | `0x018ea2bc2f8d47e9eed50614275b5f13e76f73343b80e05d597e8ab935d3abd4` |
| Talos `TalosSagaVault` | Base Sepolia 84532 | `0x3E371D82d91c9919A41d3e371eDF711acF207EFe` | `0x3b78ec3e9c9294139b6018bd39e4b9ddce53c300ecb243891227f673818e96d6` |
| `WracklineWatch` | Reactive Lasna 5318007 | `0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271` | `0x49733eabd222e92036a542e0580498fcae6b2b32b05eac91c4a962c4b0d92ff5` |
| `WracklineGate` | Base Sepolia 84532 | `0xab242cDf96b5826A495fD648c03e66713F265D92` | `0x8f0988055c8579cb1e2f1524eef91d65d087d4b4776b74a23e889608ba49009b` |

Addresses repeat across chains because the same deployer key sent the same nonce on each. They are different
contracts on different chains. Examples: the Talos token and the Lasna watch share an address, and the Talos vault shares
one with a stray Sepolia token (below).

Binding, read back from the chains: the gate's immutable callback sender is the watch (`0x798f…A271`), its service
provider is the Base Sepolia callback proxy (`0x476F…3585`), and `watch.gate()` is the gate. The watch's three
subscriptions are Cleara `SettlementExecuted` on Sepolia and Talos `SagaRecovered` and `SagaRolledBack` on Base Sepolia.

**Stray contracts.** The first Cleara deploy attempt broadcast a `MockERC20` (`0x3E371D82d91c9919A41d3e371eDF711acF207EFe`
on Sepolia) and a `SettlementAdapterV2` (`0xab242cDf96b5826A495fD648c03e66713F265D92` on Sepolia) before a parsing bug in
`origins/origins.sh` lost the output. Nothing uses them. The script was fixed and the step re-run, producing the
deployments above.

## Run 1: real Cleara settlement releases a payout

Cleara's `executeSettlement` ran on Sepolia. The watch saw the event, requested a callback, Reactive delivered it through
the callback proxy, and the gate paid the beneficiary.

| Hop | Chain | Transaction | Block |
|---|---|---|---|
| Sponsor commits 1.50 test USDC to the gate, key = obligationId (before the event) | Base Sepolia | `0x972a13cdf77ca94a1bcbd5089be4438eede7a3d73f1dc14fb272e4091f2a1e90` | |
| Real Cleara `SettlementExecuted` | Sepolia | `0x062988f8f391fef28c6cc570558d0acd328042d941575ec189edc9ab4b3fe846` | 12264948 |
| `react()` on the watch (`Seen`, `Requested`) | Lasna | `0x16bfade2f68f097956593007c92285660daeb069675d0ad071dd70de7abc2b63` | 9877815 |
| Network delivery to the gate, `Wracklined` | Base Sepolia | `0x023c5f8ab3dd4377b285b623115456dad7fd07875863f7ad60ee1862817a627d` | 67024789 |

- Commitment key (the Cleara `obligationId`): `0xf59c678c3646e107fecd38c235fb812f0af7a2c649240886a0ead498def47248`
- Commitment id: `0x5995e5bb3c6a2139da74bf11637deaa5720e6434d0c177b8f57c03812bd0133f`
- Origin amount reported: `340000000000000000000000` (340,000 at 18 decimals). Payout: **1,500,000** (1.50 at 6 decimals).
  The two are different on purpose.
- Beneficiary `0x1d771Ec828755949f4D3701647667F1F17051239`: balance 0 to 1,500,000, matching the receipt.
- Time from the origin transaction to the payout: under 15 seconds (first poll).

Unedited tool output: [`docs/evidence/run-1-cleara.txt`](evidence/run-1-cleara.txt)

## Run 2: real Talos recovery releases a payout

Talos' full saga ran on Base Sepolia: initiate, dispatch, forward effect (180 units of 300, fee 6), then a full unwind of
the remaining 114, emitting `SagaRecovered`.

| Hop | Chain | Transaction | Block |
|---|---|---|---|
| Sponsor commits 2.00 test USDC to the gate, key = sagaId (before the event) | Base Sepolia | `0x114c30fd608ef708c517a722e8b1ddd80af557dc9d18a69d41409505eca858bd` | |
| Real Talos `SagaRecovered` (`triggerRollbackByCommittedRoute`) | Base Sepolia | `0xd2cb4b9c98ffd749fea8f86aa3f3a02e2fa277453826c960e271524c980671d2` | 67025591 |
| `react()` on the watch | Lasna | `0x9e0195572fb4a378f3b248401d3cdc11274bfa105bb31c21f8de0f98ccdd2845` | 9877965 |
| Network delivery to the gate, `Wracklined` | Base Sepolia | `0x73f2a27bec38d1fdf4231c9831e5c6fbe131cc62c6e5aa5f8bbf4fec056223e5` | 67025598 |

- Commitment key (the Talos `sagaId`): `0xf8e33a0873b80bde955b25966ee24d19e8ab1fc08b19077fc114e80003773e59`
- Commitment id: `0xc13a707c276d0159dd3e8687efe7aac68b32e2da8465872a89ab1d76902cfe11`
- Origin amount reported: `114000000` (the vault's returned amount). Payout: **2,000,000**.
- Beneficiary balance 1,500,000 to 3,500,000, a delta of +2,000,000 matching the receipt.

Unedited tool output: [`docs/evidence/run-2-talos.txt`](evidence/run-2-talos.txt)

## What the runs establish

| Claim | Established by |
|---|---|
| The watch's decoders work on logs the real contracts emit | both runs, hop 1 and hop 2 |
| The real Reactive Network delivered the callback | `evidence.sh` row "delivered through the callback proxy": the destination tx went to the proxy `0x476F…3585` calling `deliverCallback(uint8,bytes)`, sent by Reactive's relayer `0xf9f6…14b0`, with a 400,000 gas limit equal to what the watch requested |
| The gate released to the right beneficiary, once, for the committed amount | the state-delta row, and `releasedCount` = 2 |
| The payout is not the origin amount | the two "origin amount reported" rows |
| Real cost | the watch spent about 0.017 REACT per `react()`. The callback transactions used about 163,000 gas |

## What the runs do not establish

- **`getCallbacks` is empty.** The system contract's `getCallbacks(reactiveTxHash)` returned `[]` for both reactive
  transactions, minutes after delivery that the proxy row proves happened. The docs say empty means "not recorded yet".
  It stayed empty, so it is not used as the delivery proof and `evidence.sh` prints it as a non-gating `NOTE`. The cause
  is not known: the getter may be unpopulated on Lasna, or keyed differently from what is documented.
- **Independence.** See the top of this file.
- **Gate-side failures live.** The watch-side failure (Run E) and the reclaim path (Run D) were exercised live. A gate in debt, a callback under 100,000 gas and a reverting recipient were not.

## Run D: reclaim, the only recovery when no event comes

A commitment keyed to a Cleara obligation that was never created was funded on Base Sepolia with the gate's one-hour
minimum delay. No event could ever match it. The sponsor then reclaimed it once the delay had passed.

- Commitment id: `0x8a111be3381936d6cf58c3c99a5e2401068877adad1ee2c99708e44b330510b6`, 1,000,000 units,
  funded in tx `0x96dee1901a3ce8bdc8c0c59ee92a94cbaad3b4bb9d478622fed8bd5124bf2711`, `reclaimAfter` = 1796330859
  (2026-12-03 20:47:39 UTC)
- **Reclaim transaction:** `0xe050febe2aa2a0a5b955eaf5090e64f85d6516dd1c75ce39e5fb6275b337282c`, Base Sepolia block
  67045137, status 1, containing the gate's `Reclaimed` event. The chain's block time was 1796330893, 34 seconds past
  the unlock.
- Balances read from the chain before and after: gate 1,000,000 to 0, sponsor 129,500,000 to 130,500,000. Exactly
  +1,000,000.
- On-chain status afterwards: `3` (Reclaimed).

Read-only simulations (`cast call`, no transaction) made against the live gate. These are not transactions and are listed
as simulations on purpose:

| Simulation | Result |
|---|---|
| Sponsor reclaims before the unlock | reverts `ReclaimLocked(1796330859)`, the unlock time stored on-chain |
| The beneficiary (not the sponsor) attempts to reclaim | reverts `NotSponsor(0x1d77…1239, 0xE295…bF6e)` |
| Sponsor reclaims a second time, after the real reclaim | reverts `NotFunded(0x8a11…510b6, 3)` |

What this shows: with no origin event, the sponsor gets the money back, once, only after the delay, and nobody else can
touch it. What it does not show: the interaction of a late event with a reclaimed commitment live. That is covered by
`test_eventAfterReclaimPaysNothing`.

## Run E: the silent failure, live (an unfunded watch)

This is the failure the primitive hides. A second watch was deployed with **0 REACT**, bound to its own gate (60-second
minimum reclaim delay), and three real Cleara settlements were driven through the same adapter. The healthy watch from
Runs 1 and 2 observed all of them.

| | Address / hash |
|---|---|
| Unfunded watch ("watch2") | `0xab242cdf96b5826a495fd648c03e66713f265d92` on Lasna, deploy tx `0x0d4a049f812d0393d2184bd00c2c919bdf2da386ae67754fe8351fcdfb5b16d0` |
| Its gate ("gate2") | `0x0119A8A24870Ce3C671233dC347458B10325340C` on Base Sepolia, trusts watch2 only |
| Funding (`depositTo`) | `0x6d1969f17dc32ccec86f8faec4c602e44ac63145f8a1bce18b8dbdf15edf13d3` |

Addresses coincide with some on other chains (same deployer, same nonce). They are different contracts.

### What happened, in order

| # | Step | watch2 `seen` | watch2 debt (wei) | gate2 `releasedCount` | Result |
|---|---|---|---|---|---|
| 0 | Deployed with 0 REACT | 0 | 0 | 0 | Active, 3 subscriptions, 0 balance, 0 reserves |
| 1 | Event 1 (real Cleara settlement `0x4292…7e9d`), commitment funded first | **1** | **18,833,400,000,000,000** | 1 | **Delivered**, payout 1,200,000. The watch ran, then owed the system contract |
| 2 | Event 2 (real settlement `0xe0d2…a6ff`), commitment funded first | **1 (unchanged)** | 18,833,400,000,000,000 | **1 (unchanged)** | **Lost.** No revert, no event, no error anywhere. Observed for 2 minutes |
| 3 | `depositTo` 1 REACT | 1 | **0** | 1 | Debt cleared. Reserves 981,166,600,000,000,000, which is exactly 1 REACT minus the debt |
| 4 | Waited 90 seconds after funding | 1 | 0 | 1 | **Event 2 was not replayed.** A lost event is lost, not queued |
| 5 | Event 3 (real settlement `0x3168…c135`), commitment funded first | **2** | 0 | **2** | **Delivered**, payout 1,400,000. Recovery is forward only |
| 6 | Sponsor reclaims event 2's stranded commitment | 2 | 0 | 2 | Reclaimed, tx `0x90e08cbf0c06d0ad6c5092f74785cf1ceb7ea6ccbf7f842c0a3f852a693a6200` |

The healthy watch1 saw events 1, 2 and 3 (its `seen` rose 2 to 3, 4, 5), so the events were on-chain and visible. They
were not delivered to watch2 only because it owed money.

### My prediction was wrong, and the real behaviour is more dangerous

I expected an unfunded watch to miss its **first** event. It did not. With a balance of 0 it still received event 1,
ran `react()`, requested the callback, and gate2 paid out. The cost of that run (0.0188 REACT) became **debt**, and the
debt is what blocked every later event. So a watch that is "funded just enough for one event" looks perfectly healthy
until the second event, and the failure then leaves no on-chain trace beyond a debt figure and a frozen counter.

### What this shows

- A watch in debt silently stops receiving events. The only signs are `seen` no longer increasing while a healthy
  watch's does, and `debt(address)` on the system contract being non-zero.
- `depositTo(address)` on the system contract repays the debt first and credits the rest to reserves, exactly.
- Recovery is forward only. Events missed while in debt are not replayed, so a commitment tied to a missed event stays
  funded until the sponsor reclaims it. That is the design's only remedy and it worked (reclaim tx above).
- The per-`react()` cost observed here was about 0.0154 REACT (reserves 981,166,600,000,000,000 down to
  965,753,200,000,000,000 across event 3).

### What this does not show

- That `script/preflight.sh health` would have flagged the failure. It reads debt, so it should, but it was not run
  during the failure window. It was not tested live.
- The gate-side failure (a gate in debt), a callback under 100,000 gas, or a reverting recipient. These remain covered
  by the test harness only.
- Whether Reactive eventually delivers missed events later. Nothing arrived in about 3 minutes of observation after
  funding, so assume not.

Unedited tool output for the two deliveries: [`failure-event-1.txt`](evidence/failure-event-1.txt),
[`failure-event-3.txt`](evidence/failure-event-3.txt). Event 2 has no destination transaction, because none occurred.

## Run F: the write path, through the shipped API binary

The HTTP API gained a write route that broadcasts a transaction **you already signed**. It holds no key. This run
exercised it for real, once, with the real binary started with `WRACKLINE_ENABLE_WRITE=1`.

| Step | What happened |
|---|---|
| 1. Start | `wrackline-api` bound to `127.0.0.1:28788`, `/healthz` reported `signs:false, holdsKeys:false, writes: enabled` |
| 2. Prepare | `approve(gate, 0)` on the Talos demo USDC. A no-op by design: it proves the path and moves nothing |
| 3. Simulate | `POST /v1/transactions/simulate` returned `ok:true, allowed:true`, gas estimate 26,523, nonce 26 |
| 4. Sign | `cast mktx` signed it locally with the deployer keystore. `mktx` never sends. The API never saw a key |
| 5. Send | `POST /v1/transactions/send` returned hash `0x1c69cec841125209964ec9d9591c437f9bc1e69aed7aa94078328c50176e7693`, outcome `submitted`, status `success` |
| 6. Read back | `cast receipt`: status 1, Base Sepolia block 67067926, `to` = the demo token. `GET /v1/transaction` agreed |
| 7. Resend the same bytes | outcome `already-known`, same hash, status `success`. Idempotent |
| 8. Forbidden transaction | The same real key signed a plain 1 wei ETH send to `0x…dEaD`. The relay answered `refused: true` ("not an allowed contract"). **The deployer's nonce stayed at 27**, so it never reached the chain |

**What this shows.** A signed transaction travels through the real API binary to a real chain and is mined. The same key's
forbidden transaction is refused before the node. Resending is safe.

**What this does not show.**
- It sent a no-op approval, not a commit, reclaim or deposit. Those take the same code path and are covered by
  `packages/sdk/test/relay.test.ts` (signed transactions on every allowed route, with a stubbed node), but they were not
  each sent live.
- One caller, from loopback. It says nothing about the rate limiter under real traffic or behaviour behind a proxy.
- It is not a security audit of the allowlist. The allowlist was mutation-tested (9 of 9 caught) and is deliberately narrow.

## Run G: cross-chain circuit breaker, live

A decision on Ethereum Sepolia froze a vault on Base Sepolia through the reactive pipeline, then a local timelocked
unfreeze lifted it. Same stack as Wrackline, used to freeze instead of to pay.

| Contract | Chain | Address |
|---|---|---|
| `GuardianController` | Ethereum Sepolia | `0xcD2dbDF36eb4f2Ae93592AFb0eDfdb63a8Aa3482` |
| `BreakerWatch` | Reactive Lasna | `0x4CAc41C3e79A9c03fB24D9828e6028c9DCE7da77` |
| `BreakerReceiver` | Base Sepolia | `0x39Cb6DAc813D5393B7e8Faeda07802Bd228f2b6D` |
| `FreezableVault` (demo target) | Base Sepolia | `0x85f3f2c7eE15C61ACe26489796553A44Fa3d0Fc8` |

Scope: `0xd6df59bafe95019fc9f1fc698877c99309263c072d0b00b8e11cdecaefcb65ae` (`keccak256("wrackline.vault.base")`).

| Hop | Chain | Transaction | Result |
|---|---|---|---|
| Before | Base Sepolia | — | A 1-unit withdrawal from the vault succeeded |
| Decision (`trip`) | Ethereum Sepolia | `0x582bf71001ef327b180c94094e647854a563aaad4ad4060b22503c937d8b4113` | `BreakerTripped` emitted |
| `react()` fan-out | Lasna | `0x22c039dfd06576e30d790ced3d05d1444e4b5cd82bab0ec61b93449d8e758193` | `Seen` + `FreezeRequested` (one destination) |
| Freeze delivered | Base Sepolia | `0x31649a43e1daa9565713ed03adabd94bda86f920d6334d92ae50e97f07b480f9` | receiver `Frozen`, the vault now frozen |

- **Latency.** The vault read `frozen` within the first 15-second poll of the trip.
- **While frozen:** `withdraw(1)` reverted `Frozen(0xd6df59…65ae)`; `deposit(1)` still succeeded (status 1). The breaker
  blocks the dangerous direction only.
- **Unfreeze (local, slow):** `requestUnfreeze` started a 60-second timer; `executeUnfreeze` before it elapsed reverted
  `UnfreezeNotReady(…, 1796337560)`; after the delay it succeeded and the vault withdrew again. The only cross-chain
  callback can freeze, never unfreeze.

**What this does not show.** One destination chain, not several at once (the end-to-end test covers two). A *decision*
trigger, not automatic *detection*. A demo vault, not a real protocol opting in. And, as everywhere here, the same operator
controls every contract, and it is testnet and unaudited.

## Run H: automatic detection, live (no human decision)

The breaker's decision trigger (Run G) replaced by a reactive detector. A withdrawal event on Ethereum Sepolia breached a
threshold and the detector froze a vault on Base Sepolia by itself, with no guardian call.

| Contract | Chain | Address |
|---|---|---|
| `MetricEmitter` (demo metric source) | Ethereum Sepolia | `0xa321D59bFd7Df9664b1b196F6f39498130Fc888a` |
| `DetectionWatch` | Reactive Lasna | `0x0197f535f1B2d03243e01F081D0C796223ad62Ee` |
| `BreakerReceiver` | Base Sepolia | `0x938572Fac88015EE5C3752D464D5355D12a871cD` |
| `FreezableVault` (target) | Base Sepolia | `0x116e9c780f25e59e2548778201e3551450aBe5B8` |

Rule: per-event cap 1,000,000 (1 tUSDC at 6 decimals), no cumulative. Scope `0xefd9ed71…`.

| Hop | Chain | Transaction | Result |
|---|---|---|---|
| Baseline | Base Sepolia | — | a withdrawal succeeded |
| Metric event (`Withdrawal`, 2,000,000) | Ethereum Sepolia | `0x7c70d6131467511a78ffdb659f3fe6dceb8beec606f7ff00803981dac2a9c5fb` | over the 1,000,000 cap |
| `react()` auto-trip + fan-out | Lasna | `0x1b5c062722f96c80c8e25c4a87a15f427cd79824c3e432672e9b673587f109e8` | `Seen` + `Tripped` + `FreezeRequested` |
| Freeze delivered | Base Sepolia | `0x2ce101d99c0ce71594530c2609fee158865627440bb10d2dc8b18f97e3a007a2` | vault frozen within the first 15-second poll |

After the freeze, `withdraw` reverted `Frozen(0xefd9ed71…)`. No human was in the loop: the detector decided from the
observed event. **Caveat:** detection reacts *after* the metric event is mined, so it contains what comes next, it does
not prevent the triggering transaction. A wrong threshold self-griefs, which is why it latches and the owner re-arms. It
cannot see absence (a stopped feed). Same operator, testnet, unaudited.

## Run I: reactive multilateral clearing, live

An obligation ledger and a settlement vault on Base Sepolia, a clearing engine on Lasna. Three participants in a ring,
240 tUSDC owed gross, netted to 40 actually moved. 83% less crossed the vault.

| Contract | Chain | Address |
|---|---|---|
| `ObligationLedger` | Base Sepolia | `0x3fE7a43Da7FD805f42fad4Ad47B38eF9DDC643D5` |
| `ClearingEngine` | Reactive Lasna | `0xa2509cd51B69da47837DfeF553231A3033efcB3B` |
| `SettlementVault` | Base Sepolia | `0x7AE9D6887681B9187bC41627187306d65D62b40d` |
| token (Talos test USDC, 6 dp) | Base Sepolia | `0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271` |

Participants, each deposited 500 tUSDC: A `0xE2959B…bF6e`, B `0x2f3c23…d853`, C `0x1d771E…1239`.
Ring: A owes B 100, B owes C 80, C owes A 60.

| Hop | Chain | Transaction | Result |
|---|---|---|---|
| Register + close (epoch 0, count 3) | Base Sepolia | close `0x1741a400484c80f26ee5cde39ac7620834d8cf64cc6bade6870958710a53df1b` | engine saw 3 obligations and the close |
| `react()` net + settle request | Lasna | `0xdc667663ff0e9f3dea518e7f83e7bfa14d4e5f986c05bd0744a24f0e102bbf99` | `EpochCleared(epoch 0, 3 obligations, 2 payments)` |
| Settlement applied | Base Sepolia | `0xb60056c1d788d4a19b2f625335e744bc784e69ebb423a2baa1fd776fe82735dd` | vault moved the net: A→B 20, A→C 20 |

Final vault balances: **A 460, B 520, C 520** tUSDC (from 500 each). Sum unchanged at 1,500 (conservation), every
participant fully cleared, and only 40 moved against 240 gross.

**Caveats.** Single token and single chain (ledger and vault both on Base; the engine is on Lasna). Same operator
controls all three participants and every contract, so this shows the mechanism, not an arm's-length clearing house.
Multi-token is multiple ledgers; cross-chain netting is deliberately not attempted (it would need a bridge and a price).
Testnet, unaudited.

## Reproduce

```bash
# facts about the origins, read-only
CLEARA_ADAPTER=0x52Ee91dF05783B31d5a12a8636C350499FAb4316 \
TALOS_VAULT=0x3E371D82d91c9919A41d3e371eDF711acF207EFe \
WATCH=0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271 GATE=0xab242cDf96b5826A495fD648c03e66713F265D92 \
  script/preflight.sh all

# read one run back from the chains
script/evidence.sh --origin-tx 0x062988f8f391fef28c6cc570558d0acd328042d941575ec189edc9ab4b3fe846 --origin-chain sepolia \
  --reactive-tx 0x16bfade2f68f097956593007c92285660daeb069675d0ad071dd70de7abc2b63 \
  --dest-tx 0x023c5f8ab3dd4377b285b623115456dad7fd07875863f7ad60ee1862817a627d \
  --gate 0xab242cDf96b5826A495fD648c03e66713F265D92 --watch 0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271
```

`evidence.sh` reads historic balances, so it needs an RPC that serves archive state. The public endpoints used here did.
