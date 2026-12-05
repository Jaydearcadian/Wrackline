# Evidence

This page lists every live run of Wrackline on testnet, with transaction hashes and explorer links. Each release run
was read back from the chains by [`script/evidence.sh`](../script/evidence.sh), which exits 0 only if every hop
verifies. Its unedited output is saved next to this page.

## What these runs are, and are not

- **One operator controls everything.** The same person deployed and drove Wrackline, both origin desks, TestUSD, the
  breaker guardian, the metric emitter and all three clearing participants. The runs show that the pieces work
  together on real networks. They do not show an unrelated party's event releasing a payout.
- **The origins are Wrackline's own demo contracts.** `SettlementDesk` and `SagaDesk` ([ORIGINS.md](ORIGINS.md)) exist
  to produce real events for these runs. No outside system uses them.
- **Testnet only.** Ethereum Sepolia (11155111), Base Sepolia (84532), Reactive Lasna (5318007). TestUSD has no value.
- **Not independently audited.** The internal review is in [AUDIT.md](AUDIT.md).
- **No mock.** No run on this page used the `WracklineEmitter` mock origin.

## Release stack v2 and the playground breaker (2026-12-05, after audit O-01)

The origins review found that a settlement's obligation id bound only the debtor and the label (audit O-01). The
`SettlementDesk` now derives it from the debtor, creditor, token and label, so the desk, the release watch (which
subscribes to the desk) and the gate (bound to the watch) were redeployed. The SagaDesk, both TestUSD copies and every
other stack are unchanged. A public playground breaker was added as its own stack.

| Contract | Chain | Address | Deploy or binding tx |
|---|---|---|---|
| `SettlementDesk` v2 | Sepolia | `0x2e8Df9faa9Ba703fa63fCF055c53E36105718376` | [`0x346b1ea0…`](https://sepolia.etherscan.io/tx/0x346b1ea0e7776129e9e1d6006a08cab56ae85649f454a062bad586336199c721) |
| `WracklineWatch` v2 (0.5 REACT) | Lasna | `0x1D784B10677e87E3E934a3aa688E86fB536c382d` | [`0x95200fc4…`](https://lasna.reactscan.net/tx/0x95200fc4a079b2c5be9410a0362ffe0d7f235e1d4e24390ea7772b342c70d233) |
| `WracklineGate` v2 (reclaim delay 600 s) | Base Sepolia | `0x019456E316cEb84FC733570fA567c34fb2E4d183` | [`0xbf65f34c…`](https://sepolia.basescan.org/tx/0xbf65f34cff2f0ff511f41a6537c7857a6a71dbbb2274bdc9a77008993b5e2aa8) |
| `setGate` | Lasna | | [`0x758954a2…`](https://lasna.reactscan.net/tx/0x758954a24c5bc8a69060dea8868161f04eb0004d4b1910dfecbea069a69a64a2) |
| Junk token for run f1 (a second TestUSD) | Sepolia | `0xe55B41FD10D69BF5130D8fdc9C65E04a7Af178f9` | `deployments/junk-token.env` |
| Playground `GuardianController` / `PlaygroundTripper` (300 s cooldown) | Sepolia | `0xdd4C7e050518fE1FBDeb9D70bE0c6eF34b17d8dd` / `0x4c377C7fB8dfF1f9a0ADA54eD58C5FF251F6c09A` | `setGuardian(tripper)` [`0xda4e6f5f…`](https://sepolia.etherscan.io/tx/0xda4e6f5f66f258a1f23c47046d0ea4aa4d310d823a96bcdc3ea46179f0e1e961) |
| Playground `BreakerWatch` (0.3 REACT) | Lasna | `0x51C6A7cF0D046834ADa682c0812f7218628f49CE` | `setDestinations` [`0xb24c76b8…`](https://lasna.reactscan.net/tx/0xb24c76b8968ceee9c26e7270fa71070ba2aef36744aacbed34c43a8dbb8f18e6) |
| Playground `BreakerReceiver` / `FreezableVault` / `PlaygroundGuardian` | Base Sepolia | `0x5C123A03fa7dA82d642d28788332de85C87e3B2e` / `0x29Bc6a6943C3b40E24a67d63EC8754FcE6818c15` / `0x71BCfe083D0A932B1536d6aeDb418a3533f802c7` | guardian handover [`0xd5d1f3b6…`](https://sepolia.basescan.org/tx/0xd5d1f3b6e4d6044fc3d316012a6e26c574d5a890f66bd496e6af30b596f3d8d4), [`0xb613587f…`](https://sepolia.basescan.org/tx/0xb613587f5633d827ef5e236dfb500f1c68eea25abde727656acfe0dffcc2f5ff) |

Records: `deployments/release.env`, `deployments/origins.env`, `deployments/playground.env`. v1 (the stack the runs
in the next section used): `deployments/release-v1.env`, `deployments/v1-origins.env`, `RETIRED_DEPLOYMENTS.nativeV1`.

**fake-settlement-f1: a fake settlement does not release (audit O-01, on-chain).** The sponsor committed 1 tUSD to "the
deployer pays the creditor in tUSD under f1", with a 2.5 tUSD floor. The deployer then settled the same label in the
junk token, paid to the beneficiary's account. The watch delivered that event and the gate recorded its proof, 15 s
after the script sent it, but its obligation id was another one, so the commitment had no releasing proof and a release
with it reverted `WrongKey`. The real settlement released the payout.

| Step | Chain | Tx |
|---|---|---|
| commit (key = the real obligation id) | Base Sepolia | [`0x9f56ddf0…`](https://sepolia.basescan.org/tx/0x9f56ddf09fd8e47ace51809be85e6483a3085fe361773e557002bab6556d13c7) |
| fake settle: junk token, paid to another account | Sepolia | [`0x50f8e492…`](https://sepolia.etherscan.io/tx/0x50f8e492118cb487b6f8b6f207106d921d0be005d531dbe54a33038c57badc90) |
| release with the fake's proof (attack, reverted `WrongKey`) | Base Sepolia | [`0xbf9dc146…`](https://sepolia.basescan.org/tx/0xbf9dc1464b0f2736fde6bc779d4da47891a2ea806daf3925ac05be597cd4dddc) |
| real settle: the creditor, in tUSD | Sepolia | [`0x806bfb3e…`](https://sepolia.etherscan.io/tx/0x806bfb3eed350112d6c127d286dac4fdd5bdbf13282b9c757fb1afef222eebdd) |
| react() | Lasna | [`0xf9d16cbf…`](https://lasna.reactscan.net/tx/0xf9d16cbfc7d77518e83f8a3858a90d743ca35f977f1cff2e4c33a10c77be3d8f) |
| callback (`Proven`), 1 s after the origin block | Base Sepolia | [`0x5daf2315…`](https://sepolia.basescan.org/tx/0x5daf23152741001ed40b5d4492a60016f76e5d10a0974bbe72890429980e1858) |
| release | Base Sepolia | [`0x3730fc7d…`](https://sepolia.basescan.org/tx/0x3730fc7dadf3ba3a58d7474923c33578d492439844ae89aa0b5451e6cc3582f1) |

`evidence.sh` exit 0, [output](evidence/native/fake-settlement-f1.txt).

| Run (v2) | Origin tx | Reactive tx | Callback tx | Release tx | Latency | evidence.sh |
|---|---|---|---|---|---|---|
| settle-n7 | [`0x1a3d1689…`](https://sepolia.etherscan.io/tx/0x1a3d168904aa212b72ea8a1399de280b73dd93a209a731266b3fd0c886328bcb) | [`0x767dda8f…`](https://lasna.reactscan.net/tx/0x767dda8f8865f231497f426e0c1f5f19be4dbfeba53411ba7bfdf851c336728e) | [`0x6cc19cac…`](https://sepolia.basescan.org/tx/0x6cc19cacf37cd30d202b77571f3072078dfea7187c8cfda4a26dd40e2ddbadb5) | [`0xc5cd3d06…`](https://sepolia.basescan.org/tx/0xc5cd3d06624db381d4411a4023403f2486d9b12f12b9ee6940c679c2040bdc55) | 2 s | exit 0, [output](evidence/native/settle-n7.txt) |
| saga-s6-recovered | [`0x9f659c56…`](https://sepolia.basescan.org/tx/0x9f659c56bc850cd008dd4ee2deccf15e30697835318d934b7b98d50d125e002b) | [`0x0bab2a34…`](https://lasna.reactscan.net/tx/0x0bab2a34fa18e0dbccf64b65f3476f7c178452b76fabf74b33ae5103be4a9c9f) | [`0x76457d21…`](https://sepolia.basescan.org/tx/0x76457d2148235d5aa90c1cccd92ff6bb76bb96581b173616a0a26acba52a3435) | [`0xf9090f91…`](https://sepolia.basescan.org/tx/0xf9090f91ef4f6304b4157ad8791a637263ea873d24bdd5dbfab730c4604d29c5) | 1 s | exit 0, [output](evidence/native/saga-s6-recovered.txt) |

settle-n7's second release reverted `NotFunded` [`0x7d7fcc0a…`](https://sepolia.basescan.org/tx/0x7d7fcc0a3ff9a644bead562f0c283f425418672799012f4b4a1491da8f8c840b); saga-s6's commitment bound to the other
outcome reverted `WrongOutcome` [`0x8f027c48…`](https://sepolia.basescan.org/tx/0x8f027c48d5d3eb1712b47899392742152431b7877752f80848d58595f96022f6).

**playground-p1: a visitor trips and lifts the public breaker.** Every step was sent from the beneficiary's account,
which holds no role anywhere. Trip block to freeze block: 1 s.

| Step | Chain | Tx |
|---|---|---|
| deposit 2 tUSD into the playground vault | Base Sepolia | [`0xd1a7dd6f…`](https://sepolia.basescan.org/tx/0xd1a7dd6f7782fa76a7a9e212d0d185bfc6505404b5ff777b674889a2996f061d) |
| `trip(reason)` on the PlaygroundTripper | Sepolia | [`0x53c80dc4…`](https://sepolia.etherscan.io/tx/0x53c80dc432b23a6d191aad15301f901f70f1ff19d371a981db2282655debda00) |
| a second trip inside the cooldown (attack, reverted `CoolingDown`) | Sepolia | [`0x95e8785b…`](https://sepolia.etherscan.io/tx/0x95e8785bdfa5c35a14e693de9e3aa7db805c352aec06775d8eef2253ca30d3fa) |
| freeze callback | Base Sepolia | [`0x91994149…`](https://sepolia.basescan.org/tx/0x9199414917930d959096f51a986dbc003ee60bd5fe4d3c14b94ca6fbe8e7ac9f) |
| withdraw while frozen (attack, reverted `Frozen`) | Base Sepolia | [`0xb3f3b532…`](https://sepolia.basescan.org/tx/0xb3f3b532ae733c4123a9556601fd23facd7f726128b945fffe9368a37ccf2388) |
| `requestUnfreeze()` on the PlaygroundGuardian | Base Sepolia | [`0x03c98662…`](https://sepolia.basescan.org/tx/0x03c9866294f94ec29d387d252236e2d020cf02c790418ba801f752e58e2483a3) |
| `executeUnfreeze()` after the 600 s timelock | Base Sepolia | [`0xe1d22b01…`](https://sepolia.basescan.org/tx/0xe1d22b0147598b2f46700a2742f5368478e70ddd50d0c9df472021c043f525f8) |
| withdraw after the unfreeze | Base Sepolia | [`0x828c9539…`](https://sepolia.basescan.org/tx/0x828c9539e067cff52c9014abbbe19c58e4519d4b1dfab415b06f3a1c607545e0) |

## Current deployment and runs (2026-12-05)

Every stack was redeployed on 2026-12-05 on the native origins and TestUSD. The release runs below used release stack v1
(its SettlementDesk, watch and gate are now `RETIRED_DEPLOYMENTS.nativeV1`); the breaker, detection and clearing stacks
are still current. The runs were made that morning, from 08:13 UTC. Every step was appended to [`deployments/campaign.jsonl`](../deployments/campaign.jsonl) as it
happened. [`docs/evidence/native/SUMMARY.md`](evidence/native/SUMMARY.md) is generated from that ledger.

### Deployment

| Contract | Chain | Address | Deploy or binding tx |
|---|---|---|---|
| `TestUSD` / `SettlementDesk` | Sepolia | `0x0b2B5c9879590a7c36bdeA95C51900B4F86840EE` / `0x77564e496aA2a2fAD35851D6fb7c9F1160b3b637` | `deployments/origins.env` |
| `TestUSD` / `SagaDesk` | Base Sepolia | `0x0CDBe0EAAAfA57EB60Fb3F1a3A5eF82B080bCF38` / `0xBBf2367212A3F9AD0E402343EF2394FcA5a468EF` | `deployments/origins.env` |
| `WracklineWatch` (3 origin subscriptions, 0.6 REACT) | Lasna | `0x6E6497DAd942B340807803B5a051812c79116187` | [`0xde72d9b0…`](https://lasna.reactscan.net/tx/0xde72d9b0ed3bcb18d6214b3b4bc766cfa5b3f7ae1f83ce572345f008df8bc858) |
| `WracklineGate` (reclaim delay 600 s, 0.0015 ETH) | Base Sepolia | `0xFebD2ed534D6180fE77902C3A4DDd23B2AAc7BC5` | [`0x5b46cf38…`](https://sepolia.basescan.org/tx/0x5b46cf388add249aec29e1a4b28a4812c817b542b783e205c8e6ff5b6263dd38) |
| `setGate` (one-shot binding) | Lasna | | [`0x5e64086c…`](https://lasna.reactscan.net/tx/0x5e64086c659694e792b3a3c46d40dbeaeadfa74978e66892f924e90f5ddc75ed) |
| `GuardianController` | Sepolia | `0x82011457639FB52Ca248239F01EdAAe3DccF5693` | `deployments/breaker.env` |
| `BreakerWatch` | Lasna | `0xA5548e66c29Bc0A900fbb2EaAe6d18B5124cEdd6` | `setDestinations` [`0x42bdad9e…`](https://lasna.reactscan.net/tx/0x42bdad9e0a721bdfaae5dbddb98897d5b96d80fa56e44a587468b67929a0fabd) |
| `BreakerReceiver` (unfreeze delay 600 s) / `FreezableVault` | Base Sepolia | `0x04584825dccA685a75878D50a8a6E456862d8d01` / `0xBB546d8626549c93977a046543596835fe311e31` | `deployments/breaker.env` |
| `MetricEmitter` (owner-only demo metric) | Sepolia | `0x4AF51cC98162507c5Af86Cd743027f62A07242Ad` | `deployments/detection.env` |
| `DetectionWatch` (per-event cap 1,000,000 units) | Lasna | `0xe5327f254394a0BDC40C3E29490387b3549A1Fc4` | `setDestinations` [`0xe3c900a4…`](https://lasna.reactscan.net/tx/0xe3c900a45ea36000deb696fcdda32379366d27ba7f66740d9c07be25cf1b641f) |
| `BreakerReceiver` / `FreezableVault` (detection) | Base Sepolia | `0x8Df786e15ce39a30B82bF032aA028B9D10941D42` / `0x290f531E4094Df1E888d2dC996dAcabB69DaEb6d` | `deployments/detection.env` |
| `ObligationLedger` (16 obligations, 8 participants) | Base Sepolia | `0x1954AFBDAd9e39FE71B5d3E2A8C0fDDAFC8f4A0D` | `deployments/clearing.env` |
| `ClearingEngine` (callback gas 700,000) | Lasna | `0x85f3f2c7eE15C61ACe26489796553A44Fa3d0Fc8` | `deployments/clearing.env` |
| `SettlementVault` (settlement timeout 3,600 s) | Base Sepolia | `0xB431eA3223aeccd0DDbC8B526EFce2F5A4f2004E` | `bindVault` [`0x3f3c399b…`](https://sepolia.basescan.org/tx/0x3f3c399bd5f99303303230edb1f23ac9b6aedf4a44b21b1a268a41881dc7716e) |

Deployer `0xE2959B9FE3a896545e0e19b254fd42C4f63AbF6e`. The same addresses are in `DEPLOYMENTS` in
[`packages/sdk/src/deployments.ts`](../packages/sdk/src/deployments.ts). Some addresses repeat across chains (for
example `0x85f3…0Fc8`, the engine here and a pre-audit vault below) because the same deployer used the same nonce on
different chains. They are different contracts.

### Summary

| Use | Runs | Verified by evidence.sh | Latency median | Latency max |
|---|---|---|---|---|
| Release: settlement | 5 | 5 | 2 s | 2 s |
| Release: saga | 5 | 5 | 1 s | 2 s |
| Release: reclaim refused after proof | 1 | 1 | 2 s | 2 s |
| Freeze: guardian decision | 2 | read back by the run | 1.5 s | 2 s |
| Freeze: detection | 2, plus 1 under-cap control | read back by the run | 2 s | 2 s |
| Net: clearing epoch | 3 | read back by the run | 1 s | 1 s |

Latency is the destination block's timestamp minus the origin block's timestamp, as recorded in the ledger. Block
timestamps have 1-second resolution. The figure starts when the origin transaction is mined, so it leaves out the time
to get it mined. The ledger's `waitedSeconds` (2 to 44 s) is how long the script waited from its commit to seeing the
proof; for settlement runs that includes sending and mining the mint, approve and settle transactions on Sepolia.

Every release paid the beneficiary 1,000,000 units (1 tUSD). The origin reported 2,500,000 for each settlement and
3,000,000 for each saga. The payout is the committed amount, not the origin amount.

26 attack transactions were sent on-chain, including the v2 and playground runs above. All 26 were mined and reverted. Three commitments whose origin event was
never sent (settle-n2, reclaim-after-proof-r1, reclaim-after-proof-r2) were reclaimed by the sponsor after
`reclaimAfter`.

### Release runs

Each saga run made two commitments on the same saga id from the same sponsor: one releasable only by `SagaRecovered`,
one only by `SagaRolledBack` (audit C-13). The first commit listed is the one the outcome released. The other was
attacked (below).

| Run | Origin event | Commit | Origin tx | Reactive tx (Lasna) | Callback tx (`Proven`) | Release tx | Latency | evidence.sh |
|---|---|---|---|---|---|---|---|---|
| settle-n1 | `SettlementExecuted` | [`0x487b7e83`](https://sepolia.basescan.org/tx/0x487b7e83df48695be1bec697a1531c2795a6518fa4ce173fc7bd36602f1aa880) | [`0xd3fa5341`](https://sepolia.etherscan.io/tx/0xd3fa5341edc6487b556b748073c578f3fffa425003ed176c3c234f42deb5622d) | [`0xcf67a3b4`](https://lasna.reactscan.net/tx/0xcf67a3b43a51fc1a4727b5043d8a28cc196fe58f02100f54820e974ac61a0ffc) | [`0x7d1e09da`](https://sepolia.basescan.org/tx/0x7d1e09da0b69332fbd826a1753ebc90dbfd13ae84c9b61bd051185e8fdf209c6) | [`0x99fa9317`](https://sepolia.basescan.org/tx/0x99fa93176eba204254cc86449c95738c7f433614ab47cb873d28a93f920ccfa0) | 2 s | exit 0, [output](evidence/native/settle-n1.txt) |
| settle-n3 | `SettlementExecuted` | [`0x47e64e8a`](https://sepolia.basescan.org/tx/0x47e64e8a3dc472ce817ebcde5f49a124b9f55b383f9af3f4505a687564eef743) | [`0x2382872d`](https://sepolia.etherscan.io/tx/0x2382872d64874135467a24e2c5c0bff25351f9aa9bf7e511749e5ee02fcd9a05) | [`0xf9d28b13`](https://lasna.reactscan.net/tx/0xf9d28b135e810f5742b65e2af0ab63c1d18f3f1ff28073c0ccd984cb51c29bf5) | [`0xb5b38357`](https://sepolia.basescan.org/tx/0xb5b383573601aa4a7ff97725be249d561f17011b0d948d5525102223246485a1) | [`0x15e6ab56`](https://sepolia.basescan.org/tx/0x15e6ab56c6ef255e6927f6b236c029da003b0e85d94f07035072b1ce004339f9) | 1 s | exit 0, [output](evidence/native/settle-n3.txt) |
| saga-s1-recovered | `SagaRecovered` | [`0x1cb622ed`](https://sepolia.basescan.org/tx/0x1cb622edaada3d0fbae972d203bc9c02b9c7a9c42452622ed7fd3f532198e4ee), [`0xc8e30ea7`](https://sepolia.basescan.org/tx/0xc8e30ea74a77ab688899ac978476d010dc07fd01c909f5c5995835fee51ca60e) | [`0xe1e1e36a`](https://sepolia.basescan.org/tx/0xe1e1e36ab85ee2b0618339c9892e24925507880e09409a1f80ab49c9ee9d6614) | [`0x1a5743d3`](https://lasna.reactscan.net/tx/0x1a5743d3aa17fab02c3a2608e6773b25948b169ee23c9161cb23ddfc487fb135) | [`0x16d797e1`](https://sepolia.basescan.org/tx/0x16d797e173fac772491ffabf335b16c571ff48d0fcf66cd0d4cf4e52f4647fcc) | [`0x2ad2a301`](https://sepolia.basescan.org/tx/0x2ad2a301fbe1b186f7ddd7b3c85e86cbd659ffc513bd8281d9f74b87cec8d8de) | 1 s | exit 0, [output](evidence/native/saga-s1-recovered.txt) |
| saga-s2-rolledback | `SagaRolledBack` | [`0x55ce3008`](https://sepolia.basescan.org/tx/0x55ce30089cf63be1725457be2302892bfc803069e9c73f24624eee6c3264a442), [`0xa8c056a2`](https://sepolia.basescan.org/tx/0xa8c056a258b33839e151978e8adb23080e8e125014d5749f036c119c766c4d06) | [`0xc4696e39`](https://sepolia.basescan.org/tx/0xc4696e390bb6a0819ee1fb264158d783e40d3da2e067e65ae81ff4e205d729c2) | [`0x2f31cec3`](https://lasna.reactscan.net/tx/0x2f31cec3abfd7fca2490d9e5342193cd13811fe1ab21c8440c7d15e8ee2679fd) | [`0xbd9a5c50`](https://sepolia.basescan.org/tx/0xbd9a5c5090095e61d6c13012911285dccb95a60af416783f3ab02d3b14d7a798) | [`0xcb83cd41`](https://sepolia.basescan.org/tx/0xcb83cd412d899b3a6b5ed1e36c928b43986170d4bdda01048f180390e57fcf80) | 2 s | exit 0, [output](evidence/native/saga-s2-rolledback.txt) |
| saga-s3-recovered | `SagaRecovered` | [`0xdb180d98`](https://sepolia.basescan.org/tx/0xdb180d98e9b099e8c910fef27cb8aeb07bbdd1c96317254351599f058fdb6024), [`0xaa3014e8`](https://sepolia.basescan.org/tx/0xaa3014e8070d7d94d7b677a116dd90f0d6ddef6280f8d750fc247a90612710fe) | [`0x116a4770`](https://sepolia.basescan.org/tx/0x116a4770ff18dbfafe8fbf00fb05c42cd8e2ccf1225b50bab7c67bd1b2e1927d) | [`0x69426ffe`](https://lasna.reactscan.net/tx/0x69426ffe364e1b327eba0c06499ced2d9218da8a0501b6b12cc323dbca6ee581) | [`0x8bedfb8f`](https://sepolia.basescan.org/tx/0x8bedfb8f4245b4b0d5628a8faf75e236dc72bd4dff5b0fbfef2f0255890066bf) | [`0xc1b6b5d2`](https://sepolia.basescan.org/tx/0xc1b6b5d2b44d79a17bf17ce9245602dcd3c3a00746cde39d0a8584589f35a16f) | 1 s | exit 0, [output](evidence/native/saga-s3-recovered.txt) |
| reclaim-after-proof-r3 | `SettlementExecuted` | [`0x3f16b702`](https://sepolia.basescan.org/tx/0x3f16b7022813e2fabc333ca31a00bdeebb824ef4ba39242ca1b9ac89fa1ea6b4) | [`0x44c8b1ef`](https://sepolia.etherscan.io/tx/0x44c8b1ef5ccd4b1fd4809ef8a7abebbad6f3042e3ecdebaae0140426ae7420b4) | [`0xebe3fb2e`](https://lasna.reactscan.net/tx/0xebe3fb2e6345b0a51c8bc4ab70cf47a6251c7cdedab0042a838284b3209c7e81) | [`0x1872cb4a`](https://sepolia.basescan.org/tx/0x1872cb4a8dc253811a9a1d53130fbde1166eb62e9a34e2faf34406f9ad340b04) | [`0xad3e4c5f`](https://sepolia.basescan.org/tx/0xad3e4c5f87b2f045b4255b300316f4568b8a0c5ed8f9d5196fd86fe83ccac54e) | 2 s | exit 0, [output](evidence/native/reclaim-after-proof-r3.txt) |
| settle-n4 | `SettlementExecuted` | [`0x73108fb9`](https://sepolia.basescan.org/tx/0x73108fb9a1d28b279bee67a061fe0ff9d89e7cefb997330d3f6c7d391cfb1431) | [`0xff90d251`](https://sepolia.etherscan.io/tx/0xff90d251905630ac4c6a3228e10b76c14068f8d85e1cd7e672569bd59fa719ec) | [`0x522bcce9`](https://lasna.reactscan.net/tx/0x522bcce9f00bcdc24550c9268c4d1832ec0ac8b97ce792dd372870dfd7a93afc) | [`0x127d6863`](https://sepolia.basescan.org/tx/0x127d68638d8e9367735c806e6172f4ed6df705d23215e693042eee294505adda) | [`0xeb985458`](https://sepolia.basescan.org/tx/0xeb985458eb70ce97420a7a78325392abb38f6fc3226e11fe5e31f2dab8877d0e) | 2 s | exit 0, [output](evidence/native/settle-n4.txt) |
| settle-n5 | `SettlementExecuted` | [`0x73d23b54`](https://sepolia.basescan.org/tx/0x73d23b54c857dceb97b581277b10f4bd794924d6e9573020f0cef2201bb5a6bc) | [`0x85c2de6f`](https://sepolia.etherscan.io/tx/0x85c2de6f8034805a5a03129aacece6a67a6ce058485c014e6dc41884f37a5743) | [`0xeb10d89e`](https://lasna.reactscan.net/tx/0xeb10d89e43ccb1d7c89c496a120204e90ab9f7fef977d2548783e2ada8f5ad0c) | [`0x44b5a8a7`](https://sepolia.basescan.org/tx/0x44b5a8a70c91cde57ac079feebab7cfa18266c04107931a2cca03ab593e55079) | [`0xecee1303`](https://sepolia.basescan.org/tx/0xecee1303985927eee796e33d0bbe5f730d14c0c873170882768dbf1daf42b224) | 1 s | exit 0, [output](evidence/native/settle-n5.txt) |
| saga-s4-rolledback | `SagaRolledBack` | [`0x0c038457`](https://sepolia.basescan.org/tx/0x0c038457d93905cc17e2d6ecf6b5d424c6cd8cb534ed51dc12fece0fb758d4ee), [`0xb3212482`](https://sepolia.basescan.org/tx/0xb3212482aca354ce34ad620c5705d628f3591abd2b2cb491e0044d2ab32aa5fc) | [`0x140ad317`](https://sepolia.basescan.org/tx/0x140ad317e5806e912b748a596dc96af052468f06937fc58560efce14813d65db) | [`0x8818905a`](https://lasna.reactscan.net/tx/0x8818905a9c11be526cfc1281071f7ced900b4880da736916c5e07e4c4a92cda0) | [`0xd223d5f6`](https://sepolia.basescan.org/tx/0xd223d5f651639df8ca6cfac4dbba97ba6ee6ca59ff6fd0942b827bb8b098f1f4) | [`0x706eb706`](https://sepolia.basescan.org/tx/0x706eb706a3493f668a239612d9495471e308947cac9fa9ca1fa9bcda5cbd52af) | 1 s | exit 0, [output](evidence/native/saga-s4-rolledback.txt) |
| settle-n6 | `SettlementExecuted` | [`0x915217cd`](https://sepolia.basescan.org/tx/0x915217cdd094d97f67cd30c16fe8480c17c8f8db1848c11a89cf1e10024eb9bf) | [`0xa3b71e63`](https://sepolia.etherscan.io/tx/0xa3b71e63e2c42a0a0574d17a667cd8a66256f9ce15c219e4afc91e0e1a0f0586) | [`0x63d0df58`](https://lasna.reactscan.net/tx/0x63d0df58f9aaf26d60679665b573ca3a6cdd17cbd8f340646a53c71866a6f3f4) | [`0x512362f4`](https://sepolia.basescan.org/tx/0x512362f42eaf916260b4e8e1a1a0c4299d502caeb1bb639ddb812c9418b2cfc8) | [`0xd9ee66a2`](https://sepolia.basescan.org/tx/0xd9ee66a2de02003598a10a57f0b6d3938f65332cab386f2d8484f5d336ad5272) | 2 s | exit 0, [output](evidence/native/settle-n6.txt) |
| saga-s5-recovered | `SagaRecovered` | [`0xe352ab69`](https://sepolia.basescan.org/tx/0xe352ab69c0312f466b304701fe9b1dd8a360ddadb977f725ffdbe49fec606fc6), [`0x7708d7d3`](https://sepolia.basescan.org/tx/0x7708d7d3e8d608189241e049c1b641c49be482c99b88791a186037fdfb154f3c) | [`0x8d7b96ef`](https://sepolia.basescan.org/tx/0x8d7b96ef9c627b45afcb81c79f6bfdbf4c6d3e2cce8586fbb5d1d4ae0a935c08) | [`0x2b02a7e1`](https://lasna.reactscan.net/tx/0x2b02a7e10f0ee7d49fd062561f80bacdb9701063e415d1267ab05c6903216f82) | [`0xdb38b209`](https://sepolia.basescan.org/tx/0xdb38b2092d213b8655f2f4439e78cc199b85efe1a5a755ab68c85b8f9f203c54) | [`0x9e1db449`](https://sepolia.basescan.org/tx/0x9e1db44992f690a89378ba00ff1963944a55363d675e1b23eba40f998e823c5f) | 1 s | exit 0, [output](evidence/native/saga-s5-recovered.txt) |

Saga opens on Base Sepolia: s1 [`0x3c0d3fa5…`](https://sepolia.basescan.org/tx/0x3c0d3fa583e606ce2c56ed544ddb3962d688c56faf14434af6a67198a04d22bc),
s2 [`0xbe4f3bfd…`](https://sepolia.basescan.org/tx/0xbe4f3bfd6232ca2dbd651944bf4924914081502f35bae881a4fb6981391af087),
s3 [`0x1f2d31f2…`](https://sepolia.basescan.org/tx/0x1f2d31f278d0a1665ca98fb07c0d31b1a01c13d5a13c8ed496f1997222375856),
s4 [`0xbde24bcc…`](https://sepolia.basescan.org/tx/0xbde24bccf621c4ee135987f8a2b0cd01de1abc5eb4197ebffcd68046d03d3e09),
s5 [`0xd4408602…`](https://sepolia.basescan.org/tx/0xd4408602bc2807f1ef04dcb1591a211dcdbab1e6477ddd7f5ab9f42ed8f35b5b).

**reclaim-after-proof-r3.** The sponsor committed, the settlement happened, and the proof reached the gate. The run
then waited past `reclaimAfter` and sent the sponsor's `reclaim` on-chain. It reverted `ReleasableByProof` (audit R-01).
The beneficiary's release went through afterwards.

**Reclaims with no event.** The ledger records a commit and no origin step for three runs. Each commitment had no proof
on the gate (`releasingProofOf` = 0), and the sponsor reclaimed it after `reclaimAfter`:

| Run | Commit | Reclaim |
|---|---|---|
| settle-n2 | [`0x4de638c5…`](https://sepolia.basescan.org/tx/0x4de638c52be7faf805c788c3605406274f6096ce8f0c17394588e7f189951150) | [`0x39f2afdc…`](https://sepolia.basescan.org/tx/0x39f2afdc9d8c4abaca30e665acafacece1c581935863b164e7dce104ca0fb604) |
| reclaim-after-proof-r1 | [`0xfef5921a…`](https://sepolia.basescan.org/tx/0xfef5921a24c670303935d6b9a32e3c13cfc616becbe2c7bd483d9f8cb3d84c54) | [`0xcf09d900…`](https://sepolia.basescan.org/tx/0xcf09d9001b383522df1ab8338bd91ad93476f6e0bdec9afcd1b3f38a2c43ad76) |
| reclaim-after-proof-r2 | [`0xa4a1c317…`](https://sepolia.basescan.org/tx/0xa4a1c317a2530784be622ccab213e5ad31b5b566536459f12de9a406b1080f98) | [`0xe225f850…`](https://sepolia.basescan.org/tx/0xe225f850d293c3589f8a6fdce6367b1f3b28bc2c5f8388ed14a4827ab630d3bf) |

### Freeze runs

**breaker-b1: a guardian decision on Sepolia freezes a vault on Base Sepolia.**

| Step | Chain | Tx |
|---|---|---|
| `trip` from a non-guardian (attack, reverted) | Sepolia | [`0x70a14986…`](https://sepolia.etherscan.io/tx/0x70a14986fe7ffa0f275e63df38bf5eeb09316a47375fa80d1ac232fd043b6676) |
| `trip(scope, reason)` by the guardian | Sepolia | [`0x492f54f9…`](https://sepolia.etherscan.io/tx/0x492f54f9f2d2f3427297257bebd6aca4ecf05d98de86e2e15f7bce14a09c882c) |
| freeze callback through the proxy | Base Sepolia | [`0x34493d38…`](https://sepolia.basescan.org/tx/0x34493d38d5b77c9d4cbc6eb86c8f3146ee5383b62d8f3b75ffdb78a2c82ebfb0) |
| `withdraw` while frozen (attack, reverted) | Base Sepolia | [`0x51814234…`](https://sepolia.basescan.org/tx/0x5181423488a1d71535c847098cbb529f3792e38940bcb2028af0461ad36f1742) |
| `requestUnfreeze` (starts the 600 s timelock) | Base Sepolia | [`0x8eea9c8d…`](https://sepolia.basescan.org/tx/0x8eea9c8d1f5f2a9a38b316f6d3da7f3148fed9a05cd86cb8ec9f41a587d43f78) |

| `executeUnfreeze`, 2,819 s after the request (`isFrozen` false) | Base Sepolia | [`0x3cb0022e…`](https://sepolia.basescan.org/tx/0x3cb0022eecfb964d3b5370a9e8075ef6cff24ae5484efbbbcb22ba220c30dad4) |

Origin block to freeze block: 1 s.

**breaker-b2: the same flow on the reopened vault, after a fresh 2 tUSD deposit.**

| Step | Chain | Tx |
|---|---|---|
| `trip` from a non-guardian (attack, reverted) | Sepolia | [`0xce9958d5…`](https://sepolia.etherscan.io/tx/0xce9958d51e70ebacbf1bb45495b8a80a3fd4f470f782db7faeb8c124889ded5b) |
| `deposit` 2 tUSD into the vault | Base Sepolia | [`0x3dd6e7ed…`](https://sepolia.basescan.org/tx/0x3dd6e7eddaabce4d4f8690eb149a70563baf8fe7c402db09471c04e75fa23ffe) |
| `trip(scope, reason)` by the guardian | Sepolia | [`0x14100430…`](https://sepolia.etherscan.io/tx/0x14100430b1f99ae6e38e4452a381cd9f6acaa3d1a3729f58c4e02d6d34959d79) |
| freeze callback through the proxy | Base Sepolia | [`0xec214bc5…`](https://sepolia.basescan.org/tx/0xec214bc59c7a0b84aca84bf100cd18c3c0a1e689c50a95b207280db0c741e2bd) |
| `withdraw` while frozen (attack, reverted) | Base Sepolia | [`0x328f1cec…`](https://sepolia.basescan.org/tx/0x328f1cecd5208b2fdac7748d33cb27ff04ac65d690be17edee5ad159a85406c0) |
| `requestUnfreeze` | Base Sepolia | [`0x29e6b394…`](https://sepolia.basescan.org/tx/0x29e6b394e78251763696a9fd0f9eacd8f82dfb60b544707460e397076bfd5842) |
| `executeUnfreeze`, 1,035 s after the request | Base Sepolia | [`0x0ba057d0…`](https://sepolia.basescan.org/tx/0x0ba057d09f2a3d821fe4057454436a59c86e71aaf9203d655d9ad9815f47fc24) |

Origin block to freeze block: 2 s.

**detection-d1: a metric event over the cap freezes a vault with no human decision.**

| Step | Chain | Tx |
|---|---|---|
| `emitWithdrawal` from a non-owner (attack, reverted) | Sepolia | [`0x23ba7e31…`](https://sepolia.etherscan.io/tx/0x23ba7e3109ec5c63bee3857bb091fe312abc120c97c92bf68cce084c9fb00ce3) |
| `emitWithdrawal(…, 2,500,000)` by the owner, over the 1,000,000 cap | Sepolia | [`0xf1b355a0…`](https://sepolia.etherscan.io/tx/0xf1b355a04fe5a0995d58307c1a8d7e8de683bda302b8d1554889e9fca186a06b) |
| freeze callback | Base Sepolia | [`0xf8811d1b…`](https://sepolia.basescan.org/tx/0xf8811d1b7fa065b6e1e35425244ad7bdaad502255df52e1ce2d3684d16773cde) |

Origin block to freeze callback: 2 s. The detector latched (`latched()` true on Lasna). It stays latched until its
owner calls `rearm`. The vault was already frozen from a check at deployment, so detection-d2 repeats the run from an
open vault.

**detection-d2: from an open vault, with a control.** Unfreeze through the timelock, rearm, send a metric under the
cap (nothing must happen), then one over it.

| Step | Chain | Tx |
|---|---|---|
| `requestUnfreeze` | Base Sepolia | [`0xd6a9a9a5…`](https://sepolia.basescan.org/tx/0xd6a9a9a53aa585964f1a3d2abb000456b833ae3df96ed870ddd57b41a65ecb08) |
| `executeUnfreeze`, 832 s after the request (`isFrozen` false) | Base Sepolia | [`0x4052fcb1…`](https://sepolia.basescan.org/tx/0x4052fcb16e471f4980d6d46d53603553712528eaa915ffd918efb0c73aa4da65) |
| `rearm` (`latched()` false) | Lasna | [`0x8dc0b119…`](https://lasna.reactscan.net/tx/0x8dc0b1191c18a4a66e32f0cc2cf73425f8a3904ed756e16c494288cabd30baab) |
| **Control:** `emitWithdrawal(…, 500,000)`, under the cap. 75 s later: `latched()` false, `isFrozen` false | Sepolia | [`0x3eacfa0c…`](https://sepolia.etherscan.io/tx/0x3eacfa0c6a1e7dd9d7641bc36f3d7b6649cfff20a5520319dbab5d89a2f24647) |
| `emitWithdrawal` from a non-owner (attack, reverted) | Sepolia | [`0xcf51dd7e…`](https://sepolia.etherscan.io/tx/0xcf51dd7e2eaa56030e8559efcd5cf2be1877bf00acac6ef3bdbfa19ad52ec90d) |
| `emitWithdrawal(…, 3,000,000)` by the owner, over the cap | Sepolia | [`0xb3b32fca…`](https://sepolia.etherscan.io/tx/0xb3b32fca61586e705134c0d0875c788f2236242184eb70eba610f50f8b0dcdb5) |
| detector trip | Lasna | [`0x7634b9ab…`](https://lasna.reactscan.net/tx/0x7634b9ab729b4c0e7ab7302648876a10d1918ad3c701728d7c7f40e7ec5e069f) |
| freeze callback (`isFrozen` true) | Base Sepolia | [`0xb65107ee…`](https://sepolia.basescan.org/tx/0xb65107ee6b0e27d38b144d6463d0afc984e3a7be0d5ee6c40f1b27e2802e25eb) |
| `requestUnfreeze`, then `executeUnfreeze` after the timelock | Base Sepolia | [`0xea34a547…`](https://sepolia.basescan.org/tx/0xea34a54716ef55f31f5806f4a9bdceda740f960cc3d371699761fbc95971028b), [`0x41e91502…`](https://sepolia.basescan.org/tx/0x41e91502921c7da0788da697651b2e58329d2b08eecd0f48fb5b980ee80b249b) |
| `rearm` after the run | Lasna | [`0x60de746d…`](https://lasna.reactscan.net/tx/0x60de746d0de23f8d903c0bbfe3924a848c41e365e5e8a47eae1954a42e75b711) |

Origin block to freeze callback: 2 s. Both over-cap metrics latched the detector 12 s after the script sent them, so the
75 s the control waited is six times that: the cap held; delivery was not slow.

### Clearing epochs

Participants: A is the deployer, B and C are two other keystores of the same operator. Each debtor deposited and then
registered; the vault locked the amount at registration. The clearer closed the epoch, the engine on Lasna netted it,
and the vault settled only the net. Amounts in tUSD.

| Epoch | Debts | Gross | Net moved | Free after (A / B / C) | Close tx | Settlement callback |
|---|---|---|---|---|---|---|
| 0 | A→B 100, B→C 80, C→A 60 | 240 | 40 | 60 / 100 / 80 | [`0x9b9d9916…`](https://sepolia.basescan.org/tx/0x9b9d99160ba91e4e071c98285b2df2d9ae16b7949f998e6bc9a515a6ce790773) | [`0x6f0b0b52…`](https://sepolia.basescan.org/tx/0x6f0b0b525985546f0cfcb1147fcaeda7dcf560984bf800ad0cd82d139e76eab1) |
| 1 | A→B 50, B→A 20 | 70 | 30 | 80 / 150 / 80 | [`0x50dfae66…`](https://sepolia.basescan.org/tx/0x50dfae66b215eda784ca0bf1bfeebd5f15d124eb8666c5508d0076d33f20861b) | [`0xe745ab7c…`](https://sepolia.basescan.org/tx/0xe745ab7c0bfadc4719595f9f9a3d25d80cba793dd951423bd1a8f90b96ed6672) |
| 2 | A→B 30, A→C 20, B→C 10 | 60 | 50 | 80 / 180 / 110 | [`0x732c5979…`](https://sepolia.basescan.org/tx/0x732c59799d8b670298bcaaf456ec6981427e2490e4a5a7f924cdb096efab8751) | [`0xd1498bdd…`](https://sepolia.basescan.org/tx/0xd1498bddd1d11c27df3945b974860e222f623a1548691b35c8ffeb7cc9e278d8) |

"Net moved" is the sum of the positive net positions, computed from the debts. The free balances are read back by the
run. After each epoch the engine reported `cleared` true and `failed` false, and nothing stayed locked. Close to
settlement: 1 s each. The deposit and register transactions are in the ledger (`register` steps).

### Attacks sent as real transactions

Each attack was mined and reverted. `script/campaign-report.py` decoded the reason by replaying the call at the block
before and matching the 4-byte selector against the compiled contracts' custom errors.

| Run | Attempt | Reverted with | Transaction |
|---|---|---|---|
| settle-n1 | release the same commitment a second time | `NotFunded(bytes32,uint8)` | [`0xaa40c7f8`](https://sepolia.basescan.org/tx/0xaa40c7f852745c2ab9e9d8c30bddeb573c41b76b4f1e2804c5e4728b813c875d) |
| settle-n3 | release the same commitment a second time | `NotFunded(bytes32,uint8)` | [`0x270e8a03`](https://sepolia.basescan.org/tx/0x270e8a03cd0f075192e13714d7aad230b4646c695476f3b4d12c0325ffd31cb0) |
| saga-s1-recovered | release the commitment bound to the other saga outcome | `WrongOutcome(uint256,uint256)` | [`0xbdd75fc0`](https://sepolia.basescan.org/tx/0xbdd75fc0a9fc9f13573be825e9b55091bbf96f372c232c7afcb6eb57c9567d00) |
| saga-s2-rolledback | release the commitment bound to the other saga outcome | `WrongOutcome(uint256,uint256)` | [`0xdfacb4b7`](https://sepolia.basescan.org/tx/0xdfacb4b72b31ddaee5528bd2f026dfa3d7228c461aff499ae71402b7b751671c) |
| saga-s3-recovered | release the commitment bound to the other saga outcome | `WrongOutcome(uint256,uint256)` | [`0xef56e801`](https://sepolia.basescan.org/tx/0xef56e801bae77f3480c6d91fd0855670aa4d6b32b24e41ba0996ae092e5329e5) |
| reclaim-after-proof-r3 | sponsor reclaims after `reclaimAfter`, with the proof already on the gate | `ReleasableByProof(bytes32,bytes32)` | [`0x7d33c834`](https://sepolia.basescan.org/tx/0x7d33c834c0a820761c8d0069a4bd3bc10c40c445e4d09e57f7ba27859369086f) |
| breaker-b1 | trip the breaker from a non-guardian account | `NotGuardian(address)` | [`0x70a14986`](https://sepolia.etherscan.io/tx/0x70a14986fe7ffa0f275e63df38bf5eeb09316a47375fa80d1ac232fd043b6676) |
| breaker-b1 | withdraw from the frozen vault | `Frozen(bytes32)` | [`0x51814234`](https://sepolia.basescan.org/tx/0x5181423488a1d71535c847098cbb529f3792e38940bcb2028af0461ad36f1742) |
| detection-d1 | emit a metric event from a non-owner account | `NotOwner(address)` | [`0x23ba7e31`](https://sepolia.etherscan.io/tx/0x23ba7e3109ec5c63bee3857bb091fe312abc120c97c92bf68cce084c9fb00ce3) |
| clearing-e0 | register a debt from an address with no deposit | `InsufficientBalance()` | [`0xd0d9e495`](https://sepolia.basescan.org/tx/0xd0d9e4950d3ec3df120e72c1c9da298fda0418e1fc747a85bf3a347955dbe967) |
| clearing-e0 | register a debt of 2^200, above the ledger's `MAX_AMOUNT` (2^128 − 1) | `AmountTooLarge(uint256)` | [`0x76b45f99`](https://sepolia.basescan.org/tx/0x76b45f990fc15adefc65e97bba6af45063070531efc97b89776b25ffc76df9d0) |
| clearing-e1 | register a debt of 2^200, above the ledger's `MAX_AMOUNT` (2^128 − 1) | `AmountTooLarge(uint256)` | [`0xb6edba78`](https://sepolia.basescan.org/tx/0xb6edba782a426b588fe33d3273d2b89f2a4fe277bd6f654af12827ca824b0515) |
| clearing-e2 | register a debt of 2^200, above the ledger's `MAX_AMOUNT` (2^128 − 1) | `AmountTooLarge(uint256)` | [`0xcdf6d825`](https://sepolia.basescan.org/tx/0xcdf6d825150e4d91817bd52095dc0ebc847d6486508bcb4e06f1c8c404714948) |
| settle-n4 | release the same commitment a second time | `NotFunded(bytes32,uint8)` | [`0x48ad4674`](https://sepolia.basescan.org/tx/0x48ad46740758dfc79d7060ff763264c0802c25b92ba3d3dc5cc795484dff0416) |
| settle-n5 | release the same commitment a second time | `NotFunded(bytes32,uint8)` | [`0xd3d18585`](https://sepolia.basescan.org/tx/0xd3d185851d6664f633918a17df4193c851759b55050501f0a2b1b3a6d922ad35) |
| saga-s4-rolledback | release the commitment bound to the other saga outcome | `WrongOutcome(uint256,uint256)` | [`0x5576ccc1`](https://sepolia.basescan.org/tx/0x5576ccc14beb399934300c40b8a7f7944d1c3e82b1541c19ab3a7db3cd117528) |
| settle-n6 | release the same commitment a second time | `NotFunded(bytes32,uint8)` | [`0xf6ae468a`](https://sepolia.basescan.org/tx/0xf6ae468a5c61948ff40366b21dc26189c6d82862879b5efa5e102d788651b24d) |
| saga-s5-recovered | release the commitment bound to the other saga outcome | `WrongOutcome(uint256,uint256)` | [`0xa8fa60b3`](https://sepolia.basescan.org/tx/0xa8fa60b36d5baf68b9079f2d39df82ec448135267ce867ec35f05dfe25124e1d) |
| breaker-b2 | trip the breaker from a non-guardian account | `NotGuardian(address)` | [`0xce9958d5…`](https://sepolia.etherscan.io/tx/0xce9958d51e70ebacbf1bb45495b8a80a3fd4f470f782db7faeb8c124889ded5b) |
| breaker-b2 | withdraw from the frozen vault | `Frozen(bytes32)` | [`0x328f1cec…`](https://sepolia.basescan.org/tx/0x328f1cecd5208b2fdac7748d33cb27ff04ac65d690be17edee5ad159a85406c0) |
| detection-d2 | emit a metric event from a non-owner account | `NotOwner(address)` | [`0xcf51dd7e…`](https://sepolia.etherscan.io/tx/0xcf51dd7e2eaa56030e8559efcd5cf2be1877bf00acac6ef3bdbfa19ad52ec90d) |

### How to re-verify

```bash
# One release run on release stack v2, read back hop by hop (read-only; settle-n7 shown)
script/evidence.sh --origin-chain sepolia \
  --origin-tx   0x1a3d168904aa212b72ea8a1399de280b73dd93a209a731266b3fd0c886328bcb \
  --reactive-tx 0x767dda8f8865f231497f426e0c1f5f19be4dbfeba53411ba7bfdf851c336728e \
  --dest-tx     0x6cc19cacf37cd30d202b77571f3072078dfea7187c8cfda4a26dd40e2ddbadb5 \
  --release-tx  0xc5cd3d06624db381d4411a4023403f2486d9b12f12b9ee6940c679c2040bdc55 \
  --gate 0x019456E316cEb84FC733570fA567c34fb2E4d183 --watch 0x1D784B10677e87E3E934a3aa688E86fB536c382d

# A run on release stack v1 (settle-n1): pass v1's gate, watch and origins record
script/evidence.sh --origin-chain sepolia --real-origins deployments/v1-origins.env \
  --origin-tx   0xd3fa5341edc6487b556b748073c578f3fffa425003ed176c3c234f42deb5622d \
  --reactive-tx 0xcf67a3b43a51fc1a4727b5043d8a28cc196fe58f02100f54820e974ac61a0ffc \
  --dest-tx     0x7d1e09da0b69332fbd826a1753ebc90dbfd13ae84c9b61bd051185e8fdf209c6 \
  --release-tx  0x99fa93176eba204254cc86449c95738c7f433614ab47cb873d28a93f920ccfa0 \
  --gate 0xFebD2ed534D6180fE77902C3A4DDd23B2AAc7BC5 --watch 0x6E6497DAd942B340807803B5a051812c79116187

# Regenerate SUMMARY.md and SUMMARY.json from the ledger (read-only; needs `forge build` for the error selectors)
python3 script/campaign-report.py

# Check every recorded binding and the watch's funding (read-only)
script/preflight.sh all
```

`evidence.sh` labels the origin `REAL ORIGIN` only if the emitter equals the desk recorded in
`deployments/origins.env`. It reads historic balances, so it needs an RPC that serves archive state. The public
endpoints used here did. The system contract's `getCallbacks` stayed empty for every delivery, so it is printed as a
non-gating `NOTE`; delivery is proven by the callback transaction going through the callback proxy.

---

## History

Two earlier sets of Wrackline contracts were deployed and run live. Their addresses are in `RETIRED_DEPLOYMENTS` in
the SDK (`postAudit`, `preAudit`). Their watches subscribed to the earlier origin contracts (the first settlement
origin and the first saga origin, [ORIGINS.md](ORIGINS.md#the-earlier-origin-contracts)), not to the current desks.

The current `evidence.sh` decodes only the current `SettlementExecuted` shape. Run against a history run, it fails the
origin-log hop and exits 1, while the callback, payout and binding rows still read OK (checked on 2026-12-05 against
Run 1). The saved outputs below were produced at the time by the `evidence.sh` of that commit.

### Post-audit deployment (2026-12-04)

After the internal audit every Wrackline contract was fixed and redeployed from commit `d11f556`, which includes the
R-01 gate fix. The earlier origin contracts were kept. The runs were made between 17:29 and 17:50 UTC. Raw
`evidence.sh` outputs for Runs 1b and 2b: [`docs/evidence/post-audit/`](evidence/post-audit/).

| Contract | Chain | Address | Deploy or binding tx |
|---|---|---|---|
| `WracklineWatch` (3 subscriptions, 0.35 REACT) | Lasna | `0x5374c4dF49A5DfF4469e962Cd3b28867C5e528a2` | `0x45e2b4b3525996667db25890d7128ffd9dbf7990decfc1006919a9d666a41225` |
| `WracklineGate` (reclaim delay 600 s) | Base Sepolia | `0x116FaaCe9518EA4e42Fa6fEd50FC238A1a129B07` | `0x55c5a5fb3a1c48795660be4065de756253683035effd6ff4c5a4c9d341059697` |
| `setGate` | Lasna | | `0x36e305194f4e77ca6c8767af39d9c7a17e1e17441369d59e10126a51724d59a2` |
| `GuardianController` | Sepolia | `0xC8AAeb9Fb411F97B4002B3145340Ba1fD1A3c0Ee` | |
| `BreakerWatch` (0.2 REACT) | Lasna | `0x8de9729922bfd84A594CEb6f711e5B8b22053D43` | `setDestinations` `0x02c495db4175877fe0c0045d1310570a42879a5483784f47b3ad18dbff263549` |
| `BreakerReceiver` / `FreezableVault` | Base Sepolia | `0xC1AbEF8861d0c7F1d2Beb14FB6d5faCC674a8799` / `0x5f5318f9957962A4B9e9bFaa9E1040CcE24CE757` | |
| `MetricEmitter` | Sepolia | `0xDf3A3Fe263Cd8Fa42c556C388a0AE8Bef390ee6D` | |
| `DetectionWatch` (cap 1,000,000, 0.2 REACT) | Lasna | `0x616e693b880B3b6Ae171E5D14daAcF7bf91fB145` | `setDestinations` `0xc3a85924f9bcfe64a5d099fce08305ad5047b6b919c21cf5f7a5a2c51ac7fd27` |
| `BreakerReceiver` / `FreezableVault` (detection) | Base Sepolia | `0xE54B7edcb36bB2FB0913986659d1ee899740DF2B` / `0x797D12D1B14050a064451Ff784B2c1cFa713608e` | |
| `ObligationLedger` (block 67,411,278) | Base Sepolia | `0xF004A89c3a83C8d2Ced51f7e1A0e08BE8641A689` | |
| `ClearingEngine` (0.3 REACT) | Lasna | `0xcD2dbDF36eb4f2Ae93592AFb0eDfdb63a8Aa3482` | |
| `SettlementVault` | Base Sepolia | `0x32FE7aCF97Ee5F1cA9E27eb680FfDfA57cBFFfdb` | `bindVault` `0x575c9e491d489875f0c0c7f675d6dcddd8f6282a3bb0c6f8e50611107f02c0c0` |

Their deploy records are in [`deployments/pre-native/`](../deployments/pre-native/). `script/preflight.sh all`
passed 22 checks and failed 0 before use. Lasna was funded through the Reactive faucet with
0.005 Sepolia ETH (`0xf3b5f92864242d76e64568311379866be18ecbd7494b152a5e8265d0e8e79029`).

### Run 1b: settlement, proof, then release through the API

| Hop | Tx |
|---|---|
| commit (id `0xa643e170...ebe78`, any outcome) | `0xdaefddcf0185fc6f08a9322ce97a0863ee50fe3b901bf4ebf63887e97209d173` |
| `authorizeSettlement` on the first settlement origin, Sepolia | `0xff6801bdaee176af48ccd16e7c45134f5c452116bc94118a8bbe258c76ea0e3c` |
| `executeSettlement` on the first settlement origin, Sepolia | `0x2cb25e1b6d6a847d860c42d4eae4e0995beb713aca94e755007f0849289f1998` |
| reactive tx on Lasna (`Seen`, `Requested`) | `0x0b30e69db0651fb1300209a3b486de157e688d07957cdb285f552b41e530cb0f` |
| callback on Base Sepolia (`Proven`, no money moved) | `0xd487359920b4f0602f68f921ba2f1090037cece15a99faa3cd13c61f645813fb` |
| release, prepared by `POST /v1/prepare/release`, signed locally, broadcast by `POST /v1/transactions/send` | `0xa71c1af75a8ce9aae3077d7c78755165d8a657a5c8854d638b4ea31bb1dc0fd9` |

`evidence.sh` exit 0. At 17:45:08, after `reclaimAfter` and with the proof on the gate, the sponsor's `reclaim` was
simulated (not sent): it reverted `ReleasableByProof(0xa643e170..., 0xef929380...)`.

### Run 2b: saga recovery with outcome-bound commitments (C-13)

| Hop | Tx |
|---|---|
| commit recovered-only (`0xb6eaf523...c434`) / rolled-back-only (`0x769b46fe...7d96`) | `0x4aefddcb5c6e0e6708853e536a1cf58c423aa82890c8dde320fae5562f4902a6` / `0xc0c15797c10b8c5132caf84614ceb03772d972e2744270f702bb0882003017b7` |
| saga opened on the first saga origin, Base Sepolia | `0x5802043db20bbbb4f3355830e1c79dc1ff9917354fdb02a18b56a2a1a6f58471` |
| `SagaRecovered` on the first saga origin, Base Sepolia | `0xb6fee351b80e0cf660eae1298f0316e881977a6e0097551d7460220a6fec2853` |
| reactive tx on Lasna | `0xf890958f283e033a3de64e6bd932623510a3bf567a280e3988f94e2855ac3be3` |
| callback (`Proven`) | `0xffda8ee055aaeb2496b61ad12c8c98e9cbdd3a2694c838f57d923d5b6eee36b8` |
| release of the recovered-only commitment | `0xc9515bf02c046dd86e9c924b58c15664dc1ed6c7c4c03b47af2c6d7699d574be` |
| rolled-back-only commitment: `release` simulated, reverts `WrongOutcome`; reclaimed after its delay | `0xf5f5bb627e71a18c8147f5b239da2640d8e83ccdfef65123e81a2975c0fb41b4` |

`evidence.sh` exit 0.

### Run Db: reclaim when no event comes

Commitment `0x9c038ea7...7851` on a settlement key that was never settled:
commit `0x14930dac8b3c83a0c50c1020396c385cb231c6f2bd58a804f65a27a223970bc3`, reclaim after 660 s
`0x2b34e26108eced1faba853066e2b11fc6855beb230f3aa15655e1f450f4afa96`. A first attempt with `RECLAIM_IN=600` reverted
on-chain `ReclaimTooSoon` (`0xc4e0b027f2b5ec38a0280d69ab45c85899c67122a61afdd0bc740d8b5f74c875`), because the script
computed the time at simulation, a few seconds before inclusion. `Commit.s.sol` now adds a 120 s `RECLAIM_MARGIN`.

### Run Gb: guardian decision, freeze, timelocked unfreeze

| Step | Tx |
|---|---|
| deposit 2 units of the first origins' test token into the vault | `0x920e0d1a4bc1d8ea2bdf63c02c3bd34c93a74665aadd7c4d8903b0d05b8c175d` |
| `trip` on Sepolia (sent 17:32:05) | `0x9d235eb858d8649d70123d7787556cb64408958d9f1e5fe73cfd01ec7ac58d2f` |
| `BreakerWatch` react on Lasna | `0xc62ad5ef6b516c4271de6ae79b74d05dd431fde0923cd15bb726e2bcc15aca54` |
| freeze callback on Base Sepolia (`isFrozen` true at 17:32:23) | `0xa8ae3643e45bbed3bea53a168d7c7046082709f57bfd96cdf7eddf5728ef9481` |
| `requestUnfreeze` / `executeUnfreeze` after 600 s | `0x94ec7c6cd649136da149127748fe2423a0079f8de4aefc0700d540b5d5449d86` / `0x54a92bb318a24b048f3e50b0189ae7e34193a3c396de7d6115d0e6504db312f3` |
| `withdraw` 1 after the unfreeze | `0x1939a3e52f9a3b5c903693ec90b729adc2bb6bde10af4ca3d6d8ffd91841611b` |

A `withdraw` simulated while frozen reverted `Frozen(0x6206d45f...)`.

### Run Hb: detection

`emitWithdrawal(…, 2,500,000)` on Sepolia
(`0xbfcf17a824e73c5da21dfc41f6be122d2b280e90f983a3db21cf61cb7e252d4f`). `DetectionWatch` tripped on Lasna
(`0x25bbadffc70549d3329d4747e09e9993bd1dcfa71bbd57381217c2a516e73203`) and the callback froze the vault on Base Sepolia
(`0xf4972cebb1ee0cc82d386ea99d043a5433829f0f189841f7a60b3f17cf19dd3d`). Left frozen and latched.

### Run Ib: clearing with collateral locked at registration (C-01, C-03)

Ring A→B 100, B→C 80, C→A 60 (240 gross).

| Step | Tx |
|---|---|
| registrations A, B, C | `0x1ae4d0c43bd406e6448047c5891e90da859b97638f04236e25bcecb6426f09c0`, `0x3f79ea3af786e278ee758463ea19970af1f3412f1a1e525920cd8dadfa462df7`, `0xee21f75c464c9aeaf59275175cf2f3cbc63d393c233805487c48a1ee30d83af8` |
| `requestClearing` (closes epoch 0) | `0x5203aba8cc2f1a049e178c0971cbefda76e5b8812e12e0f1cf409cace51bde6f` |
| engine reacts on Lasna (3 registrations, then the close) | `0x8c74f922f47f915fb4c42677db856b759542c7f12bcfedc474b293838260c526`, `0xb9e0deb166c8692ec90ee863136a0ebaa1025e01ba56bd0d9c94c53798424969`, `0x2d1866b7a02ab53f392b1e3c4424dcd47da1bbaa76502cfd7bd356f0451ba262`, `0xeb33da5bb1a178b437e1285c27c9daaa9d4f193decb32f6616df9463d3a12146` |
| settlement callback: `Settled(0, payments 2, unlocked 3)` | `0x4336bf0215c3995f2e7acc56b9e567b01555ca26fc1b0e6289c1eb4fca451355` |

After settlement: A free 60, B free 100, C free 80, nothing locked; 40 moved. Simulated before the close: a `register`
with no deposit reverted `InsufficientBalance`, and one of 2^256 − 1 reverted `AmountTooLarge`.

### Pre-audit deployment (2026-12-03)

These used the pre-audit contracts, which carry the bugs listed in [AUDIT.md](AUDIT.md). The pre-audit gate paid in
the callback itself, with no separate release. Raw `evidence.sh` outputs for Runs 1 and 2 are the two run files in
[`docs/evidence/`](evidence/); Run E's two deliveries are [`failure-event-1.txt`](evidence/failure-event-1.txt) and
[`failure-event-3.txt`](evidence/failure-event-3.txt).

| Contract | Chain | Address | Deploy tx |
|---|---|---|---|
| first settlement origin's token (18 decimals) | Sepolia | `0x705c29c04322C65a3F3DB742abf85d3288136b94` | `0xcac16f94daf24a318d57ba053008073179b40bc501f497e6a91ccab7d876a878` |
| first settlement origin | Sepolia | `0x52Ee91dF05783B31d5a12a8636C350499FAb4316` | `0xed07eb7d7a20be4ca51588d97a4cc55df6f8c9fd3ee3d92e38016c417b1fecc0` |
| first saga origin's token (6 decimals, also the payout token) | Base Sepolia | `0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271` | `0x018ea2bc2f8d47e9eed50614275b5f13e76f73343b80e05d597e8ab935d3abd4` |
| first saga origin | Base Sepolia | `0x3E371D82d91c9919A41d3e371eDF711acF207EFe` | `0x3b78ec3e9c9294139b6018bd39e4b9ddce53c300ecb243891227f673818e96d6` |
| `WracklineWatch` | Lasna | `0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271` | `0x49733eabd222e92036a542e0580498fcae6b2b32b05eac91c4a962c4b0d92ff5` |
| `WracklineGate` | Base Sepolia | `0xab242cDf96b5826A495fD648c03e66713F265D92` | `0x8f0988055c8579cb1e2f1524eef91d65d087d4b4776b74a23e889608ba49009b` |

The gate's callback sender was the watch, its service provider the Base Sepolia callback proxy
(`0x476F…3585`), and `watch.gate()` was the gate. A first deploy attempt of the settlement origin broadcast two stray
contracts on Sepolia (`0x3E371D82d91c9919A41d3e371eDF711acF207EFe` and `0xab242cDf96b5826A495fD648c03e66713F265D92`)
before a parsing bug in the deploy script lost the output. Nothing uses them.

### Run 1: settlement releases a payout

| Hop | Chain | Tx | Block |
|---|---|---|---|
| commit 1.50 of the first origins' test token, key = obligation id | Base Sepolia | `0x972a13cdf77ca94a1bcbd5089be4438eede7a3d73f1dc14fb272e4091f2a1e90` | |
| `SettlementExecuted` from the first settlement origin | Sepolia | `0x062988f8f391fef28c6cc570558d0acd328042d941575ec189edc9ab4b3fe846` | 12264948 |
| `react()` (`Seen`, `Requested`) | Lasna | `0x16bfade2f68f097956593007c92285660daeb069675d0ad071dd70de7abc2b63` | 9877815 |
| delivery to the gate, `Wracklined` | Base Sepolia | `0x023c5f8ab3dd4377b285b623115456dad7fd07875863f7ad60ee1862817a627d` | 67024789 |

Key `0xf59c678c3646e107fecd38c235fb812f0af7a2c649240886a0ead498def47248`, commitment
`0x5995e5bb3c6a2139da74bf11637deaa5720e6434d0c177b8f57c03812bd0133f`. Origin amount 340,000 at 18 decimals; payout
1,500,000 at 6 decimals. Beneficiary `0x1d771Ec828755949f4D3701647667F1F17051239` went from 0 to 1,500,000. Paid
within the first 15-second poll.

### Run 2: saga recovery releases a payout

The saga was opened, dispatched, made a forward effect (180 of 300, fee 6),
then fully unwound the remaining 114, emitting `SagaRecovered`.

| Hop | Chain | Tx | Block |
|---|---|---|---|
| commit 2.00 of the first origins' test token, key = saga id | Base Sepolia | `0x114c30fd608ef708c517a722e8b1ddd80af557dc9d18a69d41409505eca858bd` | |
| `SagaRecovered` from the first saga origin | Base Sepolia | `0xd2cb4b9c98ffd749fea8f86aa3f3a02e2fa277453826c960e271524c980671d2` | 67025591 |
| `react()` | Lasna | `0x9e0195572fb4a378f3b248401d3cdc11274bfa105bb31c21f8de0f98ccdd2845` | 9877965 |
| delivery to the gate, `Wracklined` | Base Sepolia | `0x73f2a27bec38d1fdf4231c9831e5c6fbe131cc62c6e5aa5f8bbf4fec056223e5` | 67025598 |

Key `0xf8e33a0873b80bde955b25966ee24d19e8ab1fc08b19077fc114e80003773e59`, commitment
`0xc13a707c276d0159dd3e8687efe7aac68b32e2da8465872a89ab1d76902cfe11`. Origin amount 114,000,000; payout 2,000,000;
beneficiary balance 1,500,000 to 3,500,000. The watch spent about 0.017 REACT per `react()`, and each callback used
about 163,000 gas.

### Run D: reclaim when no event comes

Commitment `0x8a111be3381936d6cf58c3c99a5e2401068877adad1ee2c99708e44b330510b6`
(1,000,000 units) was keyed to an obligation that was never created, funded in
`0x96dee1901a3ce8bdc8c0c59ee92a94cbaad3b4bb9d478622fed8bd5124bf2711` with `reclaimAfter` 1796330859 (20:47:39 UTC). The
sponsor reclaimed it in `0xe050febe2aa2a0a5b955eaf5090e64f85d6516dd1c75ce39e5fb6275b337282c` (block 67045137, 34 s past
the unlock): gate 1,000,000 to 0, sponsor +1,000,000, status 3 (Reclaimed). Simulated, not sent: a reclaim before the
unlock reverted `ReclaimLocked(1796330859)`, a reclaim by the beneficiary reverted `NotSponsor`, and a second reclaim
reverted `NotFunded(…, 3)`.

### Run E: the silent failure (an unfunded watch)

This run shows Reactive Network behaviour that Wrackline has to
work around. A second watch was deployed with 0 REACT, bound to its own gate (60 s minimum reclaim delay), and three
settlements were driven through the first settlement origin. The healthy watch from Runs 1 and 2 saw all three.

| | Address / tx |
|---|---|
| unfunded watch ("watch2") | `0xab242cdf96b5826a495fd648c03e66713f265d92` on Lasna, deploy `0x0d4a049f812d0393d2184bd00c2c919bdf2da386ae67754fe8351fcdfb5b16d0` |
| its gate ("gate2") | `0x0119A8A24870Ce3C671233dC347458B10325340C` on Base Sepolia |
| funding (`depositTo`) | `0x6d1969f17dc32ccec86f8faec4c602e44ac63145f8a1bce18b8dbdf15edf13d3` |

| # | Step | watch2 `seen` | watch2 debt (wei) | gate2 `releasedCount` | Result |
|---|---|---|---|---|---|
| 0 | deployed with 0 REACT | 0 | 0 | 0 | active, 3 subscriptions |
| 1 | event 1 (`0x4292927c091295668571b9b3609f348b3aa6926de8a052b553c2ce3141727e9d`) | 1 | 18,833,400,000,000,000 | 1 | **delivered**, payout 1,200,000; the run's cost became debt |
| 2 | event 2 (`0xe0d2affadc81e74373fe840bf8f156455b0fda7d9954c027c195bc6f9987a6ff`) | 1 | 18,833,400,000,000,000 | 1 | **lost**: no revert, no event, no error; watched for 2 minutes |
| 3 | `depositTo` 1 REACT | 1 | 0 | 1 | debt repaid first; reserves 981,166,600,000,000,000 |
| 4 | waited 90 s | 1 | 0 | 1 | event 2 was not replayed |
| 5 | event 3 (`0x31684a363abf9c366d3f340684942bae949e355dcbcf6dc90f40eefdf731c135`) | 2 | 0 | 2 | **delivered**, payout 1,400,000 |
| 6 | sponsor reclaims event 2's commitment | 2 | 0 | 2 | reclaimed, `0x90e08cbf0c06d0ad6c5092f74785cf1ceb7ea6ccbf7f842c0a3f852a693a6200` |

Event 1's hops: reactive `0x2edb6e24829fa92bef95d78edb808952b5e85867b5071039578b0c1fae7b67a9`, delivery
`0x6a4a3249d818b88c2a34b33a6ea77c4370843c69eb2a1d2b0450abc20cf89938`. Event 3's: reactive
`0x36d2ea75be704a6622aeee711f45522a11fe825cf79f2c627731a0a272929e85`, delivery
`0xd57319258e1299fbf410d18451a986a4152077aca53c7182651b12dae881778f`. Event 2 has no destination transaction.

The prediction was that an unfunded watch would miss its first event. It did not. With a balance of 0 it still ran
`react()` for event 1 and the payout went through. The cost (0.0188 REACT) became debt, and the debt blocked every later
event. A watch funded for exactly one event therefore looks healthy until the second event. After that the only signs
are a `seen` counter that stops rising while a healthy watch's rises, and a non-zero `debt(address)` on the system
contract. `depositTo` repays the debt first and credits the rest to reserves. Recovery is forward only: missed events
are not replayed, so the sponsor's `reclaim` is the only remedy. Not shown live: that `script/preflight.sh health`
would have flagged the debt (it reads debt, but was not run during the failure), a gate in debt, a callback under
100,000 gas, or a reverting recipient.

### Run F: the API write path

The real `wrackline-api` binary, started with `WRACKLINE_ENABLE_WRITE=1` on
`127.0.0.1:28788`, simulated, accepted and broadcast an `approve(gate, 0)` on the first saga origin's token that was
signed locally with `cast mktx`. Hash `0x1c69cec841125209964ec9d9591c437f9bc1e69aed7aa94078328c50176e7693`, Base Sepolia
block 67067926, status 1. Resending the same bytes returned `already-known` with the same hash. A 1 wei ETH transfer to
`0x…dEaD` signed by the same key was refused ("not an allowed contract") and the nonce stayed at 27, so it never reached
the chain. It sent a no-op, not a commit, reclaim or deposit; those share the code path and are covered by
`packages/sdk/test/relay.test.ts`.

### Run G: guardian decision freezes a vault

| Contract | Chain | Address |
|---|---|---|
| `GuardianController` | Sepolia | `0xcD2dbDF36eb4f2Ae93592AFb0eDfdb63a8Aa3482` |
| `BreakerWatch` | Lasna | `0x4CAc41C3e79A9c03fB24D9828e6028c9DCE7da77` |
| `BreakerReceiver` / `FreezableVault` | Base Sepolia | `0x39Cb6DAc813D5393B7e8Faeda07802Bd228f2b6D` / `0x85f3f2c7eE15C61ACe26489796553A44Fa3d0Fc8` |

Scope `0xd6df59bafe95019fc9f1fc698877c99309263c072d0b00b8e11cdecaefcb65ae`. `trip` on Sepolia
`0x582bf71001ef327b180c94094e647854a563aaad4ad4060b22503c937d8b4113`, `react()` on Lasna
`0x22c039dfd06576e30d790ced3d05d1444e4b5cd82bab0ec61b93449d8e758193`, freeze on Base Sepolia
`0x31649a43e1daa9565713ed03adabd94bda86f920d6334d92ae50e97f07b480f9`, frozen within the first 15-second poll. While
frozen, `withdraw(1)` reverted `Frozen` and `deposit(1)` still succeeded. `executeUnfreeze` before the 60 s timer
reverted `UnfreezeNotReady`; after it, withdrawals worked again.

### Run H: detection freezes a vault

| Contract | Chain | Address |
|---|---|---|
| `MetricEmitter` | Sepolia | `0xa321D59bFd7Df9664b1b196F6f39498130Fc888a` |
| `DetectionWatch` | Lasna | `0x0197f535f1B2d03243e01F081D0C796223ad62Ee` |
| `BreakerReceiver` / `FreezableVault` | Base Sepolia | `0x938572Fac88015EE5C3752D464D5355D12a871cD` / `0x116e9c780f25e59e2548778201e3551450aBe5B8` |

`Withdrawal` of 2,000,000 on Sepolia `0x7c70d6131467511a78ffdb659f3fe6dceb8beec606f7ff00803981dac2a9c5fb`, auto-trip on
Lasna `0x1b5c062722f96c80c8e25c4a87a15f427cd79824c3e432672e9b673587f109e8`, freeze on Base Sepolia
`0x2ce101d99c0ce71594530c2609fee158865627440bb10d2dc8b18f97e3a007a2`, within the first 15-second poll.

### Run I: clearing

| Contract | Chain | Address |
|---|---|---|
| `ObligationLedger` | Base Sepolia | `0x3fE7a43Da7FD805f42fad4Ad47B38eF9DDC643D5` |
| `ClearingEngine` | Lasna | `0xa2509cd51B69da47837DfeF553231A3033efcB3B` |
| `SettlementVault` | Base Sepolia | `0x7AE9D6887681B9187bC41627187306d65D62b40d` |

Ring A→B 100, B→C 80, C→A 60, each participant holding 500. Close
`0x1741a400484c80f26ee5cde39ac7620834d8cf64cc6bade6870958710a53df1b`, engine on Lasna
`0xdc667663ff0e9f3dea518e7f83e7bfa14d4e5f986c05bd0744a24f0e102bbf99` (`EpochCleared`, 3 obligations, 2 payments),
settlement `0xb60056c1d788d4a19b2f625335e744bc784e69ebb423a2baa1fd776fe82735dd`. Final balances A 460, B 520, C 520:
40 moved against 240 gross.

## Reproduce

New runs send transactions. They need Foundry keystores and testnet funds (see [RUNBOOK.md](RUNBOOK.md)).

```bash
export ACCOUNT=wrackline PASSWORD_FILE=/path/outside/the/repo   # keystore; BENEFICIARY_ACCOUNT [wrackline-beneficiary]
script/drive.sh deploy-origins                 # TestUSD, SettlementDesk, SagaDesk
# watch, gate and setGate: docs/RUNBOOK.md
script/deploy.sh breaker && script/deploy.sh detection && script/deploy.sh clearing

python3 script/campaign.py settle n7                     # commit, settle, prove, release, double-release attack
python3 script/campaign.py saga s6 recovered             # or rolledback; two outcome-bound commitments
python3 script/campaign.py attack-reclaim r4             # reclaim after the proof must revert ReleasableByProof
python3 script/campaign.py breaker b2                    # then, 600 s later: campaign.py unfreeze b2
python3 script/campaign.py detection d2 2500000          # re-arms a latched detector first
python3 script/campaign.py clearing e3 "A>B:100,B>C:80,C>A:60"
python3 script/campaign.py resume <run>                  # finish a run whose proof was already seen
python3 script/campaign-report.py                        # regenerate SUMMARY.md
```

Each step is appended to `deployments/campaign.jsonl` as soon as its hash is known. Each release run ends with
`evidence.sh`, whose output goes to `docs/evidence/native/<run>.txt`.
