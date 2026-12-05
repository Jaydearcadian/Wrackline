# Post-audit runs

> The live runs of 2026-12-04 on the post-audit contracts and the first origins. Retired since the 2026-12-05 redeployment. Every transaction links to its explorer.

After the internal audit every Wrackline contract was fixed and **redeployed** from commit `d11f556`, which includes the
R-01 gate fix. The origins were kept: these runs used the first settlement origin on Ethereum Sepolia and the first saga
origin on Base Sepolia, earlier contracts that Wrackline did not write
([the first origins](../reference/contracts/origins.md#first-origins)). The runs were made between 17:29 and 17:50 UTC
on 2026-12-04. Transcribed from the History section of [`docs/EVIDENCE.md`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/EVIDENCE.md).

> **Retired, and not independent.** On 2026-12-05 every stack was redeployed again on Wrackline's own `SettlementDesk`, `SagaDesk` and `TestUSD`. The
> current evidence is [Native runs](native.md). The contracts on this page are kept in the SDK as
> `RETIRED_DEPLOYMENTS.postAudit` so these transactions stay checkable; the current SDK's ABIs do not fit them. One
> operator deployed and drove Wrackline and both first origins, and the same deployer key played several roles. No run
> used the mock emitter. Testnet, test tokens, not independently audited.

| Run | Use | What it shows |
|---|---|---|
| [1b](#run-1b) | Release | A settlement on the first settlement origin, its proof, and a release sent through the API (Run F's write path) |
| [2b](#run-2b) | Release | A saga recovery on the first saga origin and outcome-specific commitments: only the recovered-only one paid |
| [Db](#run-db) | Reclaim | No event came, so the sponsor reclaimed |
| [Gb](#run-gb) | Freeze | A guardian's decision on Sepolia froze a vault on Base Sepolia, then a timelocked unfreeze |
| [Hb](#run-hb) | Freeze | A detector froze a vault with no human decision |
| [Ib](#run-ib) | Net | A three-party ring with collateral locked at registration: 240 owed, 40 moved |

## Deployments and bindings

Every binding was read back by `script/deploy.sh` or `script/preflight.sh all` (22 passed, 0 failed) before use. The
addresses are on [Deployments](../reference/deployments.md).

| Step | Chain | Transaction |
|---|---|---|
| `WracklineWatch` deployed (3 origin subscriptions, 0.35 REACT) | Reactive Lasna | [`0x45e2b4b3…1225`](https://lasna.reactscan.net/tx/0x45e2b4b3525996667db25890d7128ffd9dbf7990decfc1006919a9d666a41225) |
| `WracklineGate` deployed (reclaim delay 600 s, 0.0015 ETH) | Base Sepolia | [`0x55c5a5fb…9697`](https://sepolia.basescan.org/tx/0x55c5a5fb3a1c48795660be4065de756253683035effd6ff4c5a4c9d341059697) |
| `setGate`, the one-shot binding | Reactive Lasna | [`0x36e30519…59a2`](https://lasna.reactscan.net/tx/0x36e305194f4e77ca6c8767af39d9c7a17e1e17441369d59e10126a51724d59a2) |
| `BreakerWatch.setDestinations` (0.2 REACT) | Reactive Lasna | [`0x02c495db…3549`](https://lasna.reactscan.net/tx/0x02c495db4175877fe0c0045d1310570a42879a5483784f47b3ad18dbff263549) |
| `DetectionWatch.setDestinations` (cap 1,000,000 units, 0.2 REACT) | Reactive Lasna | [`0xc3a85924…fd27`](https://lasna.reactscan.net/tx/0xc3a85924f9bcfe64a5d099fce08305ad5047b6b919c21cf5f7a5a2c51ac7fd27) |
| `ledger.bindVault(vault)` (settlement timeout 3,600 s) | Base Sepolia | [`0x575c9e49…c0c0`](https://sepolia.basescan.org/tx/0x575c9e491d489875f0c0c7f675d6dcddd8f6282a3bb0c6f8e50611107f02c0c0) |
| 0.005 Sepolia ETH to the Reactive faucet, to fund Lasna | Ethereum Sepolia | [`0xf3b5f928…9029`](https://sepolia.etherscan.io/tx/0xf3b5f92864242d76e64568311379866be18ecbd7494b152a5e8265d0e8e79029) |

The other deploy transactions are in `deployments/breaker.env`, `detection.env` and `clearing.env` in the repository.

## Run 1b: settlement, proof, then release through the API

| Hop | Chain | Transaction |
|---|---|---|
| Commit (sponsor-bound id `0xa643e170…ebe78`, any outcome) | Base Sepolia | [`0xdaefddcf…d173`](https://sepolia.basescan.org/tx/0xdaefddcf0185fc6f08a9322ce97a0863ee50fe3b901bf4ebf63887e97209d173) |
| `authorizeSettlement` on the first settlement origin | Ethereum Sepolia | [`0xff6801bd…0e3c`](https://sepolia.etherscan.io/tx/0xff6801bdaee176af48ccd16e7c45134f5c452116bc94118a8bbe258c76ea0e3c) |
| Origin: `executeSettlement` on the first settlement origin, emits `SettlementExecuted` | Ethereum Sepolia | [`0x2cb25e1b…1998`](https://sepolia.etherscan.io/tx/0x2cb25e1b6d6a847d860c42d4eae4e0995beb713aca94e755007f0849289f1998) |
| Reactive transaction (`Seen`, `Requested`) | Reactive Lasna | [`0x0b30e69d…cb0f`](https://lasna.reactscan.net/tx/0x0b30e69db0651fb1300209a3b486de157e688d07957cdb285f552b41e530cb0f) |
| Callback (`Proven`, no money moved) | Base Sepolia | [`0xd4873599…13fb`](https://sepolia.basescan.org/tx/0xd487359920b4f0602f68f921ba2f1090037cece15a99faa3cd13c61f645813fb) |
| Release: prepared by `POST /v1/prepare/release`, signed locally by the beneficiary, broadcast by `POST /v1/transactions/send` | Base Sepolia | [`0xa71c1af7…0fd9`](https://sepolia.basescan.org/tx/0xa71c1af75a8ce9aae3077d7c78755165d8a657a5c8854d638b4ea31bb1dc0fd9) |

`script/evidence.sh` exited 0 with every hop verified and **REAL ORIGIN**:
[raw output](raw-outputs.md#run-1b-settlement). The origin reported 340,000,000,000,000,000,000,000 (origin
units); the payout was 1,500,000 (1.50 units of the first origins' test token, 6 decimals). The API found the proof with one `releasingProofOf` call
(`windows: 0`) and logged the send as one scrubbed JSON line. This release is also Run F's write path on the post-audit
contracts: the API prepared it and broadcast the beneficiary's signed bytes without seeing a key.

**R-01, live.** At 17:45:08, after `reclaimAfter` and with the proof on the gate but before the release, the sponsor's
`reclaim` was simulated against the chain. It reverts `ReleasableByProof(0xa643e170…, 0xef929380…)`. Before the fix it
would have returned the money to the sponsor.

## Run 2b: saga recovery, outcome-specific commitments

Two commitments on the same saga key from the same sponsor: one releasable only by `SagaRecovered`, one only by
`SagaRolledBack` (audit C-13). The saga ended recovered.

| Hop | Chain | Transaction |
|---|---|---|
| Commit, recovered-only (`0xb6eaf523…c434`) | Base Sepolia | [`0x4aefddcb…02a6`](https://sepolia.basescan.org/tx/0x4aefddcb5c6e0e6708853e536a1cf58c423aa82890c8dde320fae5562f4902a6) |
| Commit, rolled-back-only (`0x769b46fe…7d96`) | Base Sepolia | [`0xc0c15797…17b7`](https://sepolia.basescan.org/tx/0xc0c15797c10b8c5132caf84614ceb03772d972e2744270f702bb0882003017b7) |
| Saga opened on the first saga origin | Base Sepolia | [`0x5802043d…8471`](https://sepolia.basescan.org/tx/0x5802043db20bbbb4f3355830e1c79dc1ff9917354fdb02a18b56a2a1a6f58471) |
| Origin: `SagaRecovered` from the first saga origin | Base Sepolia | [`0xb6fee351…2853`](https://sepolia.basescan.org/tx/0xb6fee351b80e0cf660eae1298f0316e881977a6e0097551d7460220a6fec2853) |
| Reactive transaction | Reactive Lasna | [`0xf890958f…3be3`](https://lasna.reactscan.net/tx/0xf890958f283e033a3de64e6bd932623510a3bf567a280e3988f94e2855ac3be3) |
| Callback (`Proven`) | Base Sepolia | [`0xffda8ee0…36b8`](https://sepolia.basescan.org/tx/0xffda8ee055aaeb2496b61ad12c8c98e9cbdd3a2694c838f57d923d5b6eee36b8) |
| Release of the recovered-only commitment | Base Sepolia | [`0xc9515bf0…74be`](https://sepolia.basescan.org/tx/0xc9515bf02c046dd86e9c924b58c15664dc1ed6c7c4c03b47af2c6d7699d574be) |
| Rolled-back-only commitment: `release` simulated reverts `WrongOutcome`; reclaimed after its delay | Base Sepolia | [`0xf5f5bb62…41b4`](https://sepolia.basescan.org/tx/0xf5f5bb627e71a18c8147f5b239da2640d8e83ccdfef65123e81a2975c0fb41b4) |

`script/evidence.sh` exited 0, **REAL ORIGIN**: [raw output](raw-outputs.md#run-2b-saga).

## Run Db: reclaim when no event comes

Commitment `0x9c038ea7…7851` on a settlement key that was never settled. `releasingProofOf` returned 0, and the sponsor
reclaimed after 660 seconds.

| Step | Chain | Transaction |
|---|---|---|
| Commit | Base Sepolia | [`0x14930dac…0bc3`](https://sepolia.basescan.org/tx/0x14930dac8b3c83a0c50c1020396c385cb231c6f2bd58a804f65a27a223970bc3) |
| First commit attempt with `RECLAIM_IN=600`: reverted on-chain `ReclaimTooSoon` | Base Sepolia | [`0xc4e0b027…c875`](https://sepolia.basescan.org/tx/0xc4e0b027f2b5ec38a0280d69ab45c85899c67122a61afdd0bc740d8b5f74c875) |
| Reclaim | Base Sepolia | [`0x2b34e261…fa96`](https://sepolia.basescan.org/tx/0x2b34e26108eced1faba853066e2b11fc6855beb230f3aa15655e1f450f4afa96) |

The failed attempt computed the time at simulation, a few seconds before inclusion. `Commit.s.sol` now adds a
120-second `RECLAIM_MARGIN` and requires `TOKEN` explicitly.

## Run Gb: a guardian's decision freezes a vault on another chain

| Step | Chain | Transaction | Time (UTC) |
|---|---|---|---|
| Deposit 2 units of the first origins' test token into the guarded vault | Base Sepolia | [`0x920e0d1a…175d`](https://sepolia.basescan.org/tx/0x920e0d1a4bc1d8ea2bdf63c02c3bd34c93a74665aadd7c4d8903b0d05b8c175d) | |
| `trip(scope, reason)` | Ethereum Sepolia | [`0x9d235eb8…8d2f`](https://sepolia.etherscan.io/tx/0x9d235eb858d8649d70123d7787556cb64408958d9f1e5fe73cfd01ec7ac58d2f) | 17:32:05 sent |
| `BreakerWatch` reacts | Reactive Lasna | [`0xc62ad5ef…ca54`](https://lasna.reactscan.net/tx/0xc62ad5ef6b516c4271de6ae79b74d05dd431fde0923cd15bb726e2bcc15aca54) | |
| Freeze callback, through the proxy | Base Sepolia | [`0xa8ae3643…9481`](https://sepolia.basescan.org/tx/0xa8ae3643e45bbed3bea53a168d7c7046082709f57bfd96cdf7eddf5728ef9481) | `isFrozen` true at 17:32:23 |
| `withdraw` simulated while frozen | | reverts `Frozen(0x6206d45f…)` | |
| `requestUnfreeze` | Base Sepolia | [`0x94ec7c6c…9d86`](https://sepolia.basescan.org/tx/0x94ec7c6cd649136da149127748fe2423a0079f8de4aefc0700d540b5d5449d86) | |
| `executeUnfreeze`, after 600 s | Base Sepolia | [`0x54a92bb3…12f3`](https://sepolia.basescan.org/tx/0x54a92bb318a24b048f3e50b0189ae7e34193a3c396de7d6115d0e6504db312f3) | |
| `withdraw` 1 unit after the unfreeze | Base Sepolia | [`0x1939a3e5…611b`](https://sepolia.basescan.org/tx/0x1939a3e52f9a3b5c903693ec90b729adc2bb6bde10af4ca3d6d8ffd91841611b) | |

## Run Hb: detection freezes a vault with no human decision

| Step | Chain | Transaction |
|---|---|---|
| `emitWithdrawal(…, 2,500,000)` from the `MetricEmitter`'s owner, over the 1,000,000 cap | Ethereum Sepolia | [`0xbfcf17a8…2d4f`](https://sepolia.etherscan.io/tx/0xbfcf17a824e73c5da21dfc41f6be122d2b280e90f983a3db21cf61cb7e252d4f) |
| `DetectionWatch` trips | Reactive Lasna | [`0x25bbadff…3203`](https://lasna.reactscan.net/tx/0x25bbadffc70549d3329d4747e09e9993bd1dcfa71bbd57381217c2a516e73203) |
| The callback freezes the detection vault | Base Sepolia | [`0xf4972ceb…dd3d`](https://sepolia.basescan.org/tx/0xf4972cebb1ee0cc82d386ea99d043a5433829f0f189841f7a60b3f17cf19dd3d) |

Read back: frozen, and the detector latched. Left frozen and latched on purpose, as in Run H.

## Run Ib: clearing with collateral locked at registration

Three accounts each deposited first and then registered one debt of a ring: A owes B 100, B owes C 80, C owes A 60 units of
the first origins' test token (240 gross). The vault locked each debtor's amount at registration (A 100, B 80, C 60 locked, 0 free).

| Step | Chain | Transaction |
|---|---|---|
| Registration, A | Base Sepolia | [`0x1ae4d0c4…09c0`](https://sepolia.basescan.org/tx/0x1ae4d0c43bd406e6448047c5891e90da859b97638f04236e25bcecb6426f09c0) |
| Registration, B | Base Sepolia | [`0x3f79ea3a…2df7`](https://sepolia.basescan.org/tx/0x3f79ea3af786e278ee758463ea19970af1f3412f1a1e525920cd8dadfa462df7) |
| Registration, C | Base Sepolia | [`0xee21f75c…3af8`](https://sepolia.basescan.org/tx/0xee21f75c464c9aeaf59275175cf2f3cbc63d393c233805487c48a1ee30d83af8) |
| `requestClearing` (closes epoch 0) | Base Sepolia | [`0x5203aba8…de6f`](https://sepolia.basescan.org/tx/0x5203aba8cc2f1a049e178c0971cbefda76e5b8812e12e0f1cf409cace51bde6f) |
| Engine reacts to registration 1 | Reactive Lasna | [`0x8c74f922…c526`](https://lasna.reactscan.net/tx/0x8c74f922f47f915fb4c42677db856b759542c7f12bcfedc474b293838260c526) |
| Engine reacts to registration 2 | Reactive Lasna | [`0xb9e0deb1…4969`](https://lasna.reactscan.net/tx/0xb9e0deb166c8692ec90ee863136a0ebaa1025e01ba56bd0d9c94c53798424969) |
| Engine reacts to registration 3 | Reactive Lasna | [`0x2d1866b7…a262`](https://lasna.reactscan.net/tx/0x2d1866b7a02ab53f392b1e3c4424dcd47da1bbaa76502cfd7bd356f0451ba262) |
| Engine reacts to the close, nets the epoch | Reactive Lasna | [`0xeb33da5b…2146`](https://lasna.reactscan.net/tx/0xeb33da5bb1a178b437e1285c27c9daaa9d4f193decb32f6616df9463d3a12146) |
| Settlement callback: `Settled(0, payments 2, unlocked 3)` | Base Sepolia | [`0x4336bf02…1355`](https://sepolia.basescan.org/tx/0x4336bf0215c3995f2e7acc56b9e567b01555ca26fc1b0e6289c1eb4fca451355) |

After settlement: A free 60, B free 100, C free 80, nothing locked. Net movement 40: A paid 20 to B and 20 to C. Engine:
`cleared(0)` true, `failed(0)` false, `epochsCleared` 1.

Simulated against the live ledger before the close: a `register` from an address with no deposit reverts
`InsufficientBalance` (the C-03 attack can no longer start), and a `register` of 2^256 − 1 reverts `AmountTooLarge`
(C-01).

## Not re-run

**Run E** (an unfunded watch goes silent) shows Reactive Network behaviour, not a Wrackline bug, and repeating it would
cost another watch. It stays on the pre-audit contracts: [Run E](pre-audit.md#run-e).

## Reproduce

The saved outputs were produced at the time by the `evidence.sh` of that period. The current `script/evidence.sh`
decodes only the current `SettlementExecuted` shape (from `SettlementDesk`). Run against these runs, it fails the
origin-log hop and exits 1, while the callback, payout and binding rows still read OK (checked on 2026-12-05 against
Run 1). For Run 1b:

```bash
script/evidence.sh --origin-tx 0x2cb25e1b6d6a847d860c42d4eae4e0995beb713aca94e755007f0849289f1998 --origin-chain sepolia \
  --reactive-tx 0x0b30e69db0651fb1300209a3b486de157e688d07957cdb285f552b41e530cb0f \
  --dest-tx 0xd487359920b4f0602f68f921ba2f1090037cece15a99faa3cd13c61f645813fb \
  --release-tx 0xa71c1af75a8ce9aae3077d7c78755165d8a657a5c8854d638b4ea31bb1dc0fd9 \
  --gate 0x116FaaCe9518EA4e42Fa6fEd50FC238A1a129B07 --watch 0x5374c4dF49A5DfF4469e962Cd3b28867C5e528a2
```

A run that verifies end to end with today's tools is on [Native runs](native.md#reproduce).
