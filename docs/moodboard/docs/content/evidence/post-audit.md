---
title: Post-audit runs
kicker: Evidence
description: The live runs on the current contracts, 2026-12-04. Every transaction links to its explorer. Read back from the chains by script/evidence.sh.
sources: docs/EVIDENCE.md, docs/evidence/post-audit/run-1b-cleara.txt, docs/evidence/post-audit/run-2b-talos.txt
---

After the internal audit every Wrackline contract was fixed and **redeployed** from commit `d11f556`. The Cleara and
Talos origins were not: the fixes are all in Wrackline's own code. These runs were made on the new contracts between
17:29 and 17:50 UTC on 2026-12-04. Transcribed from
[`docs/EVIDENCE.md`, "Post-audit redeployment and runs"](src:docs/EVIDENCE.md).

:::note What these runs are, and are not
Real origin code, freshly deployed. **Not independent:** one person controls Wrackline, Cleara and Talos, and the same
deployer key played several roles. No run used the mock emitter. Testnet, test tokens, not independently audited.
:::

| Run | Use | What it shows |
|---|---|---|
| [1b](#run-1b) | Release | A real Cleara settlement, its proof, and a release sent through the API (Run F's write path) |
| [2b](#run-2b) | Release | A real Talos recovery and outcome-specific commitments: only the recovered-only one paid |
| [Db](#run-db) | Reclaim | No event came, so the sponsor reclaimed |
| [Gb](#run-gb) | Freeze | A guardian's decision on Sepolia froze a vault on Base Sepolia, then a timelocked unfreeze |
| [Hb](#run-hb) | Freeze | A detector froze a vault with no human decision |
| [Ib](#run-ib) | Net | A three-party ring with collateral locked at registration: 240 owed, 40 moved |

## Deployments and bindings {#deployments}

Every binding was read back by `script/deploy.sh` or `script/preflight.sh all` (22 passed, 0 failed) before use. The
addresses are on [Deployments](page:reference/deployments).

| Step | Chain | Transaction |
|---|---|---|
| `WracklineWatch` deployed (3 real origin subscriptions, 0.35 REACT) | [[chain:lasna]] | [](tx:lasna:0x45e2b4b3525996667db25890d7128ffd9dbf7990decfc1006919a9d666a41225) |
| `WracklineGate` deployed (reclaim delay 600 s, 0.0015 ETH) | [[chain:base]] | [](tx:base:0x55c5a5fb3a1c48795660be4065de756253683035effd6ff4c5a4c9d341059697) |
| `setGate`, the one-shot binding | [[chain:lasna]] | [](tx:lasna:0x36e305194f4e77ca6c8767af39d9c7a17e1e17441369d59e10126a51724d59a2) |
| `BreakerWatch.setDestinations` (0.2 REACT) | [[chain:lasna]] | [](tx:lasna:0x02c495db4175877fe0c0045d1310570a42879a5483784f47b3ad18dbff263549) |
| `DetectionWatch.setDestinations` (cap 1,000,000 units, 0.2 REACT) | [[chain:lasna]] | [](tx:lasna:0xc3a85924f9bcfe64a5d099fce08305ad5047b6b919c21cf5f7a5a2c51ac7fd27) |
| `ledger.bindVault(vault)` (settlement timeout 3,600 s) | [[chain:base]] | [](tx:base:0x575c9e491d489875f0c0c7f675d6dcddd8f6282a3bb0c6f8e50611107f02c0c0) |
| 0.005 Sepolia ETH to the Reactive faucet, to fund Lasna | [[chain:sepolia]] | [](tx:sepolia:0xf3b5f92864242d76e64568311379866be18ecbd7494b152a5e8265d0e8e79029) |

The other deploy transactions are in `deployments/breaker.env`, `detection.env` and `clearing.env` in the repository.

## Run 1b: real Cleara settlement, proof, then release through the API {#run-1b}

| Hop | Chain | Transaction |
|---|---|---|
| Commit (sponsor-bound id `0xa643e170…ebe78`, any outcome) | [[chain:base]] | [](tx:base:0xdaefddcf0185fc6f08a9322ce97a0863ee50fe3b901bf4ebf63887e97209d173) |
| Origin: Cleara `executeSettlement` | [[chain:sepolia]] | [](tx:sepolia:0x2cb25e1b6d6a847d860c42d4eae4e0995beb713aca94e755007f0849289f1998) |
| Reactive transaction (`Seen`, `Requested`) | [[chain:lasna]] | [](tx:lasna:0x0b30e69db0651fb1300209a3b486de157e688d07957cdb285f552b41e530cb0f) |
| Callback (`Proven`, no money moved) | [[chain:base]] | [](tx:base:0xd487359920b4f0602f68f921ba2f1090037cece15a99faa3cd13c61f645813fb) |
| Release: prepared by `POST /v1/prepare/release`, signed locally by the beneficiary, broadcast by `POST /v1/transactions/send` | [[chain:base]] | [](tx:base:0xa71c1af75a8ce9aae3077d7c78755165d8a657a5c8854d638b4ea31bb1dc0fd9) |

`script/evidence.sh` exited 0 with every hop verified and **REAL ORIGIN**:
[raw output](page:evidence/raw-outputs#run-1b-cleara). The origin reported 340,000,000,000,000,000,000,000 (origin
units); the payout was 1,500,000 (1.50 test USDC). The API found the proof with one `releasingProofOf` call
(`windows: 0`) and logged the send as one scrubbed JSON line. This release is also Run F's write path on the post-audit
contracts: the API prepared it and broadcast the beneficiary's signed bytes without seeing a key.

**R-01, live.** At 17:45:08, after `reclaimAfter` and with the proof on the gate but before the release, the sponsor's
`reclaim` was simulated against the chain. It reverts `ReleasableByProof(0xa643e170…, 0xef929380…)`. Before the fix it
would have returned the money to the sponsor.

## Run 2b: real Talos recovery, outcome-specific commitments {#run-2b}

Two commitments on the same saga key from the same sponsor: one releasable only by `SagaRecovered`, one only by
`SagaRolledBack` (audit C-13). The saga ended recovered.

| Hop | Chain | Transaction |
|---|---|---|
| Commit, recovered-only (`0xb6eaf523…c434`) | [[chain:base]] | [](tx:base:0x4aefddcb5c6e0e6708853e536a1cf58c423aa82890c8dde320fae5562f4902a6) |
| Commit, rolled-back-only (`0x769b46fe…7d96`) | [[chain:base]] | [](tx:base:0xc0c15797c10b8c5132caf84614ceb03772d972e2744270f702bb0882003017b7) |
| Origin: Talos `SagaRecovered` | [[chain:base]] | [](tx:base:0xb6fee351b80e0cf660eae1298f0316e881977a6e0097551d7460220a6fec2853) |
| Reactive transaction | [[chain:lasna]] | [](tx:lasna:0xf890958f283e033a3de64e6bd932623510a3bf567a280e3988f94e2855ac3be3) |
| Callback (`Proven`) | [[chain:base]] | [](tx:base:0xffda8ee055aaeb2496b61ad12c8c98e9cbdd3a2694c838f57d923d5b6eee36b8) |
| Release of the recovered-only commitment | [[chain:base]] | [](tx:base:0xc9515bf02c046dd86e9c924b58c15664dc1ed6c7c4c03b47af2c6d7699d574be) |
| Rolled-back-only commitment: `release` simulated reverts `WrongOutcome`; reclaimed after its delay | [[chain:base]] | [](tx:base:0xf5f5bb627e71a18c8147f5b239da2640d8e83ccdfef65123e81a2975c0fb41b4) |

`script/evidence.sh` exited 0, **REAL ORIGIN**: [raw output](page:evidence/raw-outputs#run-2b-talos).

## Run Db: reclaim when no event comes {#run-db}

Commitment `0x9c038ea7…7851` on a Cleara key that was never settled. `releasingProofOf` returned 0, and the sponsor
reclaimed after 660 seconds.

| Step | Chain | Transaction |
|---|---|---|
| Commit | [[chain:base]] | [](tx:base:0x14930dac8b3c83a0c50c1020396c385cb231c6f2bd58a804f65a27a223970bc3) |
| First commit attempt with `RECLAIM_IN=600`: reverted on-chain `ReclaimTooSoon` | [[chain:base]] | [](tx:base:0xc4e0b027f2b5ec38a0280d69ab45c85899c67122a61afdd0bc740d8b5f74c875) |
| Reclaim | [[chain:base]] | [](tx:base:0x2b34e26108eced1faba853066e2b11fc6855beb230f3aa15655e1f450f4afa96) |

The failed attempt computed the time at simulation, a few seconds before inclusion. `Commit.s.sol` now adds a
120-second `RECLAIM_MARGIN` and requires `TOKEN` explicitly.

## Run Gb: a guardian's decision freezes a vault on another chain {#run-gb}

| Step | Chain | Transaction | Time (UTC) |
|---|---|---|---|
| Deposit 2 tUSDC into the guarded vault | [[chain:base]] | [](tx:base:0x920e0d1a4bc1d8ea2bdf63c02c3bd34c93a74665aadd7c4d8903b0d05b8c175d) | |
| `trip(scope, reason)` | [[chain:sepolia]] | [](tx:sepolia:0x9d235eb858d8649d70123d7787556cb64408958d9f1e5fe73cfd01ec7ac58d2f) | 17:32:05 sent |
| `BreakerWatch` reacts | [[chain:lasna]] | [](tx:lasna:0xc62ad5ef6b516c4271de6ae79b74d05dd431fde0923cd15bb726e2bcc15aca54) | |
| Freeze callback, through the proxy | [[chain:base]] | [](tx:base:0xa8ae3643e45bbed3bea53a168d7c7046082709f57bfd96cdf7eddf5728ef9481) | `isFrozen` true at 17:32:23 |
| `withdraw` simulated while frozen | | reverts `Frozen(0x6206d45f…)` | |
| `requestUnfreeze` | [[chain:base]] | [](tx:base:0x94ec7c6cd649136da149127748fe2423a0079f8de4aefc0700d540b5d5449d86) | |
| `executeUnfreeze`, after 600 s | [[chain:base]] | [](tx:base:0x54a92bb318a24b048f3e50b0189ae7e34193a3c396de7d6115d0e6504db312f3) | |
| `withdraw` 1 tUSDC after the unfreeze | [[chain:base]] | [](tx:base:0x1939a3e52f9a3b5c903693ec90b729adc2bb6bde10af4ca3d6d8ffd91841611b) | |

## Run Hb: detection freezes a vault with no human decision {#run-hb}

| Step | Chain | Transaction |
|---|---|---|
| `emitWithdrawal(…, 2,500,000)` from the `MetricEmitter`'s owner, over the 1,000,000 cap | [[chain:sepolia]] | [](tx:sepolia:0xbfcf17a824e73c5da21dfc41f6be122d2b280e90f983a3db21cf61cb7e252d4f) |
| `DetectionWatch` trips | [[chain:lasna]] | [](tx:lasna:0x25bbadffc70549d3329d4747e09e9993bd1dcfa71bbd57381217c2a516e73203) |
| The callback freezes the detection vault | [[chain:base]] | [](tx:base:0xf4972cebb1ee0cc82d386ea99d043a5433829f0f189841f7a60b3f17cf19dd3d) |

Read back: frozen, and the detector latched. Left frozen and latched on purpose, as in Run H, which is why `monitorAll`
reports the detection breaker as `warning`.

## Run Ib: clearing with collateral locked at registration {#run-ib}

Three accounts each deposited first and then registered one debt of a ring: A owes B 100, B owes C 80, C owes A 60 tUSDC
(240 gross). The vault locked each debtor's amount at registration (A 100, B 80, C 60 locked, 0 free).

| Step | Chain | Transaction |
|---|---|---|
| Registration, A | [[chain:base]] | [](tx:base:0x1ae4d0c43bd406e6448047c5891e90da859b97638f04236e25bcecb6426f09c0) |
| Registration, B | [[chain:base]] | [](tx:base:0x3f79ea3af786e278ee758463ea19970af1f3412f1a1e525920cd8dadfa462df7) |
| Registration, C | [[chain:base]] | [](tx:base:0xee21f75c464c9aeaf59275175cf2f3cbc63d393c233805487c48a1ee30d83af8) |
| `requestClearing` (closes epoch 0) | [[chain:base]] | [](tx:base:0x5203aba8cc2f1a049e178c0971cbefda76e5b8812e12e0f1cf409cace51bde6f) |
| Engine reacts to registration 1 | [[chain:lasna]] | [](tx:lasna:0x8c74f922f47f915fb4c42677db856b759542c7f12bcfedc474b293838260c526) |
| Engine reacts to registration 2 | [[chain:lasna]] | [](tx:lasna:0xb9e0deb166c8692ec90ee863136a0ebaa1025e01ba56bd0d9c94c53798424969) |
| Engine reacts to registration 3 | [[chain:lasna]] | [](tx:lasna:0x2d1866b7a02ab53f392b1e3c4424dcd47da1bbaa76502cfd7bd356f0451ba262) |
| Engine reacts to the close, nets the epoch | [[chain:lasna]] | [](tx:lasna:0xeb33da5bb1a178b437e1285c27c9daaa9d4f193decb32f6616df9463d3a12146) |
| Settlement callback: `Settled(0, payments 2, unlocked 3)` | [[chain:base]] | [](tx:base:0x4336bf0215c3995f2e7acc56b9e567b01555ca26fc1b0e6289c1eb4fca451355) |

After settlement: A free 60, B free 100, C free 80, nothing locked. Net movement 40: A paid 20 to B and 20 to C. Engine:
`cleared(0)` true, `failed(0)` false, `epochsCleared` 1.

Simulated against the live ledger before the close: a `register` from an address with no deposit reverts
`InsufficientBalance` (the C-03 attack can no longer start), and a `register` of 2^256 − 1 reverts `AmountTooLarge`
(C-01).

## Not re-run {#not-rerun}

**Run E** (an unfunded watch goes silent) shows Reactive Network behaviour, not a Wrackline bug, and repeating it would
cost another watch. It stays on the pre-audit contracts: [Run E](page:evidence/pre-audit#run-e).

## Reproduce {#reproduce}

`script/evidence.sh` reads one run back from the chains and exits 0 only if every gating hop verifies. It reads historic
balances, so it needs RPCs that serve archive state; the public endpoints used here did. For Run 1b:

```bash
script/evidence.sh --origin-tx 0x2cb25e1b6d6a847d860c42d4eae4e0995beb713aca94e755007f0849289f1998 --origin-chain sepolia \
  --reactive-tx 0x0b30e69db0651fb1300209a3b486de157e688d07957cdb285f552b41e530cb0f \
  --dest-tx 0xd487359920b4f0602f68f921ba2f1090037cece15a99faa3cd13c61f645813fb \
  --release-tx 0xa71c1af75a8ce9aae3077d7c78755165d8a657a5c8854d638b4ea31bb1dc0fd9 \
  --gate 0x116FaaCe9518EA4e42Fa6fEd50FC238A1a129B07 --watch 0x5374c4dF49A5DfF4469e962Cd3b28867C5e528a2
```

Or from TypeScript, with the SDK's `verifyRun`: [Quickstart](page:get-started/quickstart#verify).
