# Native runs

> The live campaign of 2026-12-05 on Wrackline's own origins, SettlementDesk and SagaDesk. Every transaction links to its explorer.

On 2026-12-05 every Wrackline stack was redeployed on Wrackline's own origin contracts: `SettlementDesk` on
Ethereum Sepolia, `SagaDesk` on Base Sepolia, and the `TestUSD` token (tUSD, 6 decimals) on both
([Origin contracts](../reference/contracts/origins.md)). The runs on this page started at 08:13 UTC that day. The
campaign script appended every step to `deployments/campaign.jsonl` as soon as its hash was known, and
`script/campaign-report.py` generates [`docs/evidence/native/SUMMARY.md`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/native/SUMMARY.md) from
that ledger. Transcribed from [`docs/EVIDENCE.md`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/EVIDENCE.md) and the ledger.

> **What these runs are, and are not.** **One operator controls everything.** The same person deployed and drove Wrackline, both desks, TestUSD, the breaker
> guardian, the metric emitter and all three clearing participants. The runs show the pieces working together on real
> networks. They do not show an unrelated party's event releasing a payout. No run used the `WracklineEmitter` mock.
> Testnet only, TestUSD has no value, and nothing here has had an independent audit.

## Release stack v2 and the playground (after audit O-01)

The origins review found that a settlement's id bound only the debtor and the label (audit O-01). The fixed
`SettlementDesk` binds the creditor and token too, so the desk, the release watch and the gate were redeployed. The
SagaDesk, both TestUSD copies and the other stacks are unchanged. A public playground breaker was added as its own
stack. The runs further down this page used release stack v1, now `RETIRED_DEPLOYMENTS.nativeV1`.

| Contract | Chain | Address | Deploy or binding tx |
|---|---|---|---|
| `SettlementDesk` v2 | Ethereum Sepolia | [`0x2e8Df9fa…8376`](https://sepolia.etherscan.io/address/0x2e8Df9faa9Ba703fa63fCF055c53E36105718376) | [`0x346b1ea0…c721`](https://sepolia.etherscan.io/tx/0x346b1ea0e7776129e9e1d6006a08cab56ae85649f454a062bad586336199c721) |
| `WracklineWatch` v2 | Reactive Lasna | [`0x1D784B10…382d`](https://lasna.reactscan.net/address/0x1D784B10677e87E3E934a3aa688E86fB536c382d) | [`0x95200fc4…d233`](https://lasna.reactscan.net/tx/0x95200fc4a079b2c5be9410a0362ffe0d7f235e1d4e24390ea7772b342c70d233) |
| `WracklineGate` v2 | Base Sepolia | [`0x019456E3…d183`](https://sepolia.basescan.org/address/0x019456E316cEb84FC733570fA567c34fb2E4d183) | [`0xbf65f34c…2aa8`](https://sepolia.basescan.org/tx/0xbf65f34cff2f0ff511f41a6537c7857a6a71dbbb2274bdc9a77008993b5e2aa8), `setGate` [`0x758954a2…64a2`](https://lasna.reactscan.net/tx/0x758954a24c5bc8a69060dea8868161f04eb0004d4b1910dfecbea069a69a64a2) |
| `PlaygroundTripper` (anyone trips, 300 s cooldown) | Ethereum Sepolia | [`0x4c377C7f…c09A`](https://sepolia.etherscan.io/address/0x4c377C7fB8dfF1f9a0ADA54eD58C5FF251F6c09A) | [`0x8cfeaae1…84f6`](https://sepolia.etherscan.io/tx/0x8cfeaae1caf70b45972cd29c8ef21b6b1b17b7d6ca979b904485561e1b2284f6) |
| Playground `BreakerWatch` | Reactive Lasna | [`0x51C6A7cF…49CE`](https://lasna.reactscan.net/address/0x51C6A7cF0D046834ADa682c0812f7218628f49CE) | `deployments/playground.env` |
| `PlaygroundGuardian` (anyone unfreezes, 600 s timelock) / vault | Base Sepolia | [`0x71BCfe08…02c7`](https://sepolia.basescan.org/address/0x71BCfe083D0A932B1536d6aeDb418a3533f802c7) / [`0x29Bc6a69…8c15`](https://sepolia.basescan.org/address/0x29Bc6a6943C3b40E24a67d63EC8754FcE6818c15) | [`0xb613587f…f5ff`](https://sepolia.basescan.org/tx/0xb613587f5633d827ef5e236dfb500f1c68eea25abde727656acfe0dffcc2f5ff) |

**fake-settlement-f1.** The sponsor committed 1 tUSD to "the deployer pays the creditor in tUSD under f1". The deployer
first settled the same label in a junk token, paid to another account. The watch delivered it and the gate recorded its
proof, but that proof carries another obligation id: the release with it reverted `WrongKey`. Then the real settlement
released the payout, 1 s from origin block to callback.

| Step | Chain | Tx |
|---|---|---|
| commit | Base Sepolia | [`0x9f56ddf0…13c7`](https://sepolia.basescan.org/tx/0x9f56ddf09fd8e47ace51809be85e6483a3085fe361773e557002bab6556d13c7) |
| fake settle (junk token, another account) | Ethereum Sepolia | [`0x50f8e492…dc90`](https://sepolia.etherscan.io/tx/0x50f8e492118cb487b6f8b6f207106d921d0be005d531dbe54a33038c57badc90) |
| release with the fake's proof (attack, reverted `WrongKey`) | Base Sepolia | [`0xbf9dc146…dddc`](https://sepolia.basescan.org/tx/0xbf9dc1464b0f2736fde6bc779d4da47891a2ea806daf3925ac05be597cd4dddc) |
| real settle | Ethereum Sepolia | [`0x806bfb3e…ebdd`](https://sepolia.etherscan.io/tx/0x806bfb3eed350112d6c127d286dac4fdd5bdbf13282b9c757fb1afef222eebdd) |
| callback (`Proven`) | Base Sepolia | [`0x5daf2315…1858`](https://sepolia.basescan.org/tx/0x5daf23152741001ed40b5d4492a60016f76e5d10a0974bbe72890429980e1858) |
| release | Base Sepolia | [`0x3730fc7d…82f1`](https://sepolia.basescan.org/tx/0x3730fc7dadf3ba3a58d7474923c33578d492439844ae89aa0b5451e6cc3582f1) |

**settle-n7 and saga-s6-recovered** ran the usual flow on v2: proof 2 s and 1 s after the origin block, `evidence.sh`
exit 0 ([n7](raw-outputs.md#settle-n7), [s6](raw-outputs.md#saga-s6-recovered)). Releases:
[`0xc5cd3d06…dc55`](https://sepolia.basescan.org/tx/0xc5cd3d06624db381d4411a4023403f2486d9b12f12b9ee6940c679c2040bdc55), [`0xf9090f91…29c5`](https://sepolia.basescan.org/tx/0xf9090f91ef4f6304b4157ad8791a637263ea873d24bdd5dbfab730c4604d29c5).

**playground-p1.** A visitor's account, with no role anywhere, tripped the playground breaker on Sepolia; the vault on
Base froze 1 s after the trip block. A second trip inside the cooldown reverted `CoolingDown`, and a withdrawal while
frozen reverted `Frozen`. The visitor requested the unfreeze, executed it after the 600 s timelock, and withdrew.

| Step | Chain | Tx |
|---|---|---|
| trip | Ethereum Sepolia | [`0x53c80dc4…da00`](https://sepolia.etherscan.io/tx/0x53c80dc432b23a6d191aad15301f901f70f1ff19d371a981db2282655debda00) |
| second trip (attack, reverted `CoolingDown`) | Ethereum Sepolia | [`0x95e8785b…d3fa`](https://sepolia.etherscan.io/tx/0x95e8785bdfa5c35a14e693de9e3aa7db805c352aec06775d8eef2253ca30d3fa) |
| freeze callback | Base Sepolia | [`0x91994149…ac9f`](https://sepolia.basescan.org/tx/0x9199414917930d959096f51a986dbc003ee60bd5fe4d3c14b94ca6fbe8e7ac9f) |
| withdraw while frozen (attack, reverted `Frozen`) | Base Sepolia | [`0xb3f3b532…2388`](https://sepolia.basescan.org/tx/0xb3f3b532ae733c4123a9556601fd23facd7f726128b945fffe9368a37ccf2388) |
| request, then execute the unfreeze | Base Sepolia | [`0x03c98662…83a3`](https://sepolia.basescan.org/tx/0x03c9866294f94ec29d387d252236e2d020cf02c790418ba801f752e58e2483a3), [`0xe1d22b01…25f8`](https://sepolia.basescan.org/tx/0xe1d22b0147598b2f46700a2742f5368478e70ddd50d0c9df472021c043f525f8) |
| withdraw after the unfreeze | Base Sepolia | [`0x828c9539…45e0`](https://sepolia.basescan.org/tx/0x828c9539e067cff52c9014abbbe19c58e4519d4b1dfab415b06f3a1c607545e0) |

## Summary

| Use | Runs | Verified | Latency |
|---|---|---|---|
| Release: settlement | 5: [settle-n1, n3, n4, n5, n6](#settlement) | 5 by `evidence.sh` | median 2 s, max 2 s |
| Release: saga | 5: [saga-s1 to s5](#saga) | 5 by `evidence.sh` | median 1 s, max 2 s |
| Release: reclaim refused after proof | 1: [reclaim-after-proof-r3](#reclaim-after-proof) | 1 by `evidence.sh` | 2 s |
| Release: reclaim with no event | 3: [settle-n2, reclaim-after-proof-r1, r2](#reclaim-no-event) | read back by the run | no event |
| Freeze: guardian decision | [breaker-b1, breaker-b2](#breaker) | read back by the run | 1 s, 2 s |
| Freeze: automatic detection | [detection-d1, detection-d2](#detection), plus an under-cap control | read back by the run | 2 s, 2 s |
| Net: clearing epoch | 3: [clearing-e0, e1, e2](#net) | read back by the run | 1 s each |

The campaign keeps appending runs to the ledger. `SUMMARY.md` is regenerated from it and is the complete list; this
page covers the runs above.

**Latency** is the destination block's timestamp minus the origin block's timestamp, as recorded in the ledger. Block
timestamps have 1-second resolution. The clock starts when the origin transaction is mined, so it leaves out the time
to get it mined. The ledger's `waitedSeconds` (2 to 44 s) is how long the script waited from its
commit to seeing the proof; for settlement runs that includes sending and mining the mint, approve and settle
transactions on Sepolia.

**Amounts.** Every release paid the beneficiary 1,000,000 units (1 tUSD). The origin reported 2,500,000 for each
settlement and 3,000,000 for each saga. The gate pays the committed amount, never the origin amount.

**Attacks.** The campaign sent its 26 attacks as real transactions (21 below, 5 in the v2 and playground runs above). Every one was mined and reverted, with the custom
error the contract is meant to raise ([list](#attacks)).

## Deployment

Deployer `0xE2959B9FE3a896545e0e19b254fd42C4f63AbF6e`. The rows marked v1 are `RETIRED_DEPLOYMENTS.nativeV1`; the others are still `DEPLOYMENTS` in the SDK
([Deployments](../reference/deployments.md#live)).

| Contract | Chain | Address | Deploy or binding tx |
|---|---|---|---|
| `TestUSD` | Ethereum Sepolia | [`0x0b2B5c98…40EE`](https://sepolia.etherscan.io/address/0x0b2B5c9879590a7c36bdeA95C51900B4F86840EE) | `deployments/origins.env` |
| `SettlementDesk` v1 (retired) | Ethereum Sepolia | [`0x77564e49…b637`](https://sepolia.etherscan.io/address/0x77564e496aA2a2fAD35851D6fb7c9F1160b3b637) | `deployments/v1-origins.env` |
| `TestUSD` | Base Sepolia | [`0x0CDBe0EA…CF38`](https://sepolia.basescan.org/address/0x0CDBe0EAAAfA57EB60Fb3F1a3A5eF82B080bCF38) | `deployments/origins.env` |
| `SagaDesk` | Base Sepolia | [`0xBBf23672…68EF`](https://sepolia.basescan.org/address/0xBBf2367212A3F9AD0E402343EF2394FcA5a468EF) | `deployments/origins.env` |
| `WracklineWatch` v1 (retired; 3 origin subscriptions, 0.6 REACT) | Reactive Lasna | [`0x6E6497DA…6187`](https://lasna.reactscan.net/address/0x6E6497DAd942B340807803B5a051812c79116187) | [`0xde72d9b0…c858`](https://lasna.reactscan.net/tx/0xde72d9b0ed3bcb18d6214b3b4bc766cfa5b3f7ae1f83ce572345f008df8bc858) |
| `WracklineGate` v1 (retired; reclaim delay 600 s, 0.0015 ETH) | Base Sepolia | [`0xFebD2ed5…7BC5`](https://sepolia.basescan.org/address/0xFebD2ed534D6180fE77902C3A4DDd23B2AAc7BC5) | [`0x5b46cf38…dd38`](https://sepolia.basescan.org/tx/0x5b46cf388add249aec29e1a4b28a4812c817b542b783e205c8e6ff5b6263dd38) |
| `setGate`, the one-shot binding | Reactive Lasna | | [`0x5e64086c…75ed`](https://lasna.reactscan.net/tx/0x5e64086c659694e792b3a3c46d40dbeaeadfa74978e66892f924e90f5ddc75ed) |
| `GuardianController` | Ethereum Sepolia | [`0x82011457…5693`](https://sepolia.etherscan.io/address/0x82011457639FB52Ca248239F01EdAAe3DccF5693) | `deployments/breaker.env` |
| `BreakerWatch` | Reactive Lasna | [`0xA5548e66…Edd6`](https://lasna.reactscan.net/address/0xA5548e66c29Bc0A900fbb2EaAe6d18B5124cEdd6) | `setDestinations` [`0x42bdad9e…fabd`](https://lasna.reactscan.net/tx/0x42bdad9e0a721bdfaae5dbddb98897d5b96d80fa56e44a587468b67929a0fabd) |
| `BreakerReceiver` (unfreeze delay 600 s) | Base Sepolia | [`0x04584825…8d01`](https://sepolia.basescan.org/address/0x04584825dccA685a75878D50a8a6E456862d8d01) | `deployments/breaker.env` |
| `FreezableVault` | Base Sepolia | [`0xBB546d86…1e31`](https://sepolia.basescan.org/address/0xBB546d8626549c93977a046543596835fe311e31) | `deployments/breaker.env` |
| `MetricEmitter` (owner-only demo metric) | Ethereum Sepolia | [`0x4AF51cC9…42Ad`](https://sepolia.etherscan.io/address/0x4AF51cC98162507c5Af86Cd743027f62A07242Ad) | `deployments/detection.env` |
| `DetectionWatch` (per-event cap 1,000,000 units) | Reactive Lasna | [`0xe5327f25…1Fc4`](https://lasna.reactscan.net/address/0xe5327f254394a0BDC40C3E29490387b3549A1Fc4) | `setDestinations` [`0xe3c900a4…641f`](https://lasna.reactscan.net/tx/0xe3c900a45ea36000deb696fcdda32379366d27ba7f66740d9c07be25cf1b641f) |
| `BreakerReceiver` (detection) | Base Sepolia | [`0x8Df786e1…1D42`](https://sepolia.basescan.org/address/0x8Df786e15ce39a30B82bF032aA028B9D10941D42) | `deployments/detection.env` |
| `FreezableVault` (detection) | Base Sepolia | [`0x290f531E…Eb6d`](https://sepolia.basescan.org/address/0x290f531E4094Df1E888d2dC996dAcabB69DaEb6d) | `deployments/detection.env` |
| `ObligationLedger` (16 obligations, 8 participants) | Base Sepolia | [`0x1954AFBD…4A0D`](https://sepolia.basescan.org/address/0x1954AFBDAd9e39FE71B5d3E2A8C0fDDAFC8f4A0D) | `deployments/clearing.env` |
| `ClearingEngine` (callback gas 700,000) | Reactive Lasna | [`0x85f3f2c7…0Fc8`](https://lasna.reactscan.net/address/0x85f3f2c7eE15C61ACe26489796553A44Fa3d0Fc8) | `deployments/clearing.env` |
| `SettlementVault` (settlement timeout 3,600 s) | Base Sepolia | [`0xB431eA32…004E`](https://sepolia.basescan.org/address/0xB431eA3223aeccd0DDbC8B526EFce2F5A4f2004E) | `bindVault` [`0x3f3c399b…716e`](https://sepolia.basescan.org/tx/0x3f3c399bd5f99303303230edb1f23ac9b6aedf4a44b21b1a268a41881dc7716e) |

Some addresses repeat across chains. `0x85f3…0Fc8` is the clearing engine on Lasna here and a pre-audit breaker vault
on Base Sepolia, because the same deployer used the same nonce on different chains. They are different contracts.

## Release runs

Each release run commits a payout on Base Sepolia, triggers the origin event, waits for the watch on Lasna to prove it
on the gate, and then releases. `script/evidence.sh` read every run back from the three chains and exited 0, with the
origin labelled **REAL ORIGIN** because the emitter is the desk recorded in `deployments/origins.env`.

### Settlement

The debtor calls `SettlementDesk.settle` on Sepolia, which emits `SettlementExecuted`.

| Run | Commit | Origin (`settle`) | Reactive | Callback (`Proven`) | Release | Latency | evidence.sh |
|---|---|---|---|---|---|---|---|
| settle-n1 | [`0x487b7e83…a880`](https://sepolia.basescan.org/tx/0x487b7e83df48695be1bec697a1531c2795a6518fa4ce173fc7bd36602f1aa880) | [`0xd3fa5341…622d`](https://sepolia.etherscan.io/tx/0xd3fa5341edc6487b556b748073c578f3fffa425003ed176c3c234f42deb5622d) | [`0xcf67a3b4…0ffc`](https://lasna.reactscan.net/tx/0xcf67a3b43a51fc1a4727b5043d8a28cc196fe58f02100f54820e974ac61a0ffc) | [`0x7d1e09da…09c6`](https://sepolia.basescan.org/tx/0x7d1e09da0b69332fbd826a1753ebc90dbfd13ae84c9b61bd051185e8fdf209c6) | [`0x99fa9317…cfa0`](https://sepolia.basescan.org/tx/0x99fa93176eba204254cc86449c95738c7f433614ab47cb873d28a93f920ccfa0) | 2 s | [exit 0](raw-outputs.md#settle-n1) |
| settle-n3 | [`0x47e64e8a…f743`](https://sepolia.basescan.org/tx/0x47e64e8a3dc472ce817ebcde5f49a124b9f55b383f9af3f4505a687564eef743) | [`0x2382872d…9a05`](https://sepolia.etherscan.io/tx/0x2382872d64874135467a24e2c5c0bff25351f9aa9bf7e511749e5ee02fcd9a05) | [`0xf9d28b13…9bf5`](https://lasna.reactscan.net/tx/0xf9d28b135e810f5742b65e2af0ab63c1d18f3f1ff28073c0ccd984cb51c29bf5) | [`0xb5b38357…85a1`](https://sepolia.basescan.org/tx/0xb5b383573601aa4a7ff97725be249d561f17011b0d948d5525102223246485a1) | [`0x15e6ab56…39f9`](https://sepolia.basescan.org/tx/0x15e6ab56c6ef255e6927f6b236c029da003b0e85d94f07035072b1ce004339f9) | 1 s | [exit 0](raw-outputs.md#settle-n3) |
| settle-n4 | [`0x73108fb9…1431`](https://sepolia.basescan.org/tx/0x73108fb9a1d28b279bee67a061fe0ff9d89e7cefb997330d3f6c7d391cfb1431) | [`0xff90d251…19ec`](https://sepolia.etherscan.io/tx/0xff90d251905630ac4c6a3228e10b76c14068f8d85e1cd7e672569bd59fa719ec) | [`0x522bcce9…3afc`](https://lasna.reactscan.net/tx/0x522bcce9f00bcdc24550c9268c4d1832ec0ac8b97ce792dd372870dfd7a93afc) | [`0x127d6863…adda`](https://sepolia.basescan.org/tx/0x127d68638d8e9367735c806e6172f4ed6df705d23215e693042eee294505adda) | [`0xeb985458…7d0e`](https://sepolia.basescan.org/tx/0xeb985458eb70ce97420a7a78325392abb38f6fc3226e11fe5e31f2dab8877d0e) | 2 s | [exit 0](raw-outputs.md#settle-n4) |
| settle-n5 | [`0x73d23b54…a6bc`](https://sepolia.basescan.org/tx/0x73d23b54c857dceb97b581277b10f4bd794924d6e9573020f0cef2201bb5a6bc) | [`0x85c2de6f…5743`](https://sepolia.etherscan.io/tx/0x85c2de6f8034805a5a03129aacece6a67a6ce058485c014e6dc41884f37a5743) | [`0xeb10d89e…ad0c`](https://lasna.reactscan.net/tx/0xeb10d89e43ccb1d7c89c496a120204e90ab9f7fef977d2548783e2ada8f5ad0c) | [`0x44b5a8a7…5079`](https://sepolia.basescan.org/tx/0x44b5a8a70c91cde57ac079feebab7cfa18266c04107931a2cca03ab593e55079) | [`0xecee1303…b224`](https://sepolia.basescan.org/tx/0xecee1303985927eee796e33d0bbe5f730d14c0c873170882768dbf1daf42b224) | 1 s | [exit 0](raw-outputs.md#settle-n5) |
| settle-n6 | [`0x915217cd…b9bf`](https://sepolia.basescan.org/tx/0x915217cdd094d97f67cd30c16fe8480c17c8f8db1848c11a89cf1e10024eb9bf) | [`0xa3b71e63…0586`](https://sepolia.etherscan.io/tx/0xa3b71e63e2c42a0a0574d17a667cd8a66256f9ce15c219e4afc91e0e1a0f0586) | [`0x63d0df58…f3f4`](https://lasna.reactscan.net/tx/0x63d0df58f9aaf26d60679665b573ca3a6cdd17cbd8f340646a53c71866a6f3f4) | [`0x512362f4…cfc8`](https://sepolia.basescan.org/tx/0x512362f42eaf916260b4e8e1a1a0c4299d502caeb1bb639ddb812c9418b2cfc8) | [`0xd9ee66a2…5272`](https://sepolia.basescan.org/tx/0xd9ee66a2de02003598a10a57f0b6d3938f65332cab386f2d8484f5d336ad5272) | 2 s | [exit 0](raw-outputs.md#settle-n6) |

### Saga

The agent opens a saga on the `SagaDesk`, then ends it with `recover` (`SagaRecovered`) or `rollBack`
(`SagaRolledBack`). Each saga run made two commitments on the same saga id from the same sponsor: one releasable only by
`SagaRecovered`, one only by `SagaRolledBack`. The first commit listed is the one the outcome released. The campaign then
tried to release the other one ([attacks](#attacks)).

| Run | Outcome | Commits (released, attacked) | Origin | Reactive | Callback (`Proven`) | Release | Latency | evidence.sh |
|---|---|---|---|---|---|---|---|---|
| saga-s1-recovered | `SagaRecovered` | [`0x1cb622ed…e4ee`](https://sepolia.basescan.org/tx/0x1cb622edaada3d0fbae972d203bc9c02b9c7a9c42452622ed7fd3f532198e4ee), [`0xc8e30ea7…a60e`](https://sepolia.basescan.org/tx/0xc8e30ea74a77ab688899ac978476d010dc07fd01c909f5c5995835fee51ca60e) | [`0xe1e1e36a…6614`](https://sepolia.basescan.org/tx/0xe1e1e36ab85ee2b0618339c9892e24925507880e09409a1f80ab49c9ee9d6614) | [`0x1a5743d3…b135`](https://lasna.reactscan.net/tx/0x1a5743d3aa17fab02c3a2608e6773b25948b169ee23c9161cb23ddfc487fb135) | [`0x16d797e1…7fcc`](https://sepolia.basescan.org/tx/0x16d797e173fac772491ffabf335b16c571ff48d0fcf66cd0d4cf4e52f4647fcc) | [`0x2ad2a301…d8de`](https://sepolia.basescan.org/tx/0x2ad2a301fbe1b186f7ddd7b3c85e86cbd659ffc513bd8281d9f74b87cec8d8de) | 1 s | [exit 0](raw-outputs.md#saga-s1-recovered) |
| saga-s2-rolledback | `SagaRolledBack` | [`0x55ce3008…a442`](https://sepolia.basescan.org/tx/0x55ce30089cf63be1725457be2302892bfc803069e9c73f24624eee6c3264a442), [`0xa8c056a2…4d06`](https://sepolia.basescan.org/tx/0xa8c056a258b33839e151978e8adb23080e8e125014d5749f036c119c766c4d06) | [`0xc4696e39…29c2`](https://sepolia.basescan.org/tx/0xc4696e390bb6a0819ee1fb264158d783e40d3da2e067e65ae81ff4e205d729c2) | [`0x2f31cec3…79fd`](https://lasna.reactscan.net/tx/0x2f31cec3abfd7fca2490d9e5342193cd13811fe1ab21c8440c7d15e8ee2679fd) | [`0xbd9a5c50…a798`](https://sepolia.basescan.org/tx/0xbd9a5c5090095e61d6c13012911285dccb95a60af416783f3ab02d3b14d7a798) | [`0xcb83cd41…cf80`](https://sepolia.basescan.org/tx/0xcb83cd412d899b3a6b5ed1e36c928b43986170d4bdda01048f180390e57fcf80) | 2 s | [exit 0](raw-outputs.md#saga-s2-rolledback) |
| saga-s3-recovered | `SagaRecovered` | [`0xdb180d98…6024`](https://sepolia.basescan.org/tx/0xdb180d98e9b099e8c910fef27cb8aeb07bbdd1c96317254351599f058fdb6024), [`0xaa3014e8…10fe`](https://sepolia.basescan.org/tx/0xaa3014e8070d7d94d7b677a116dd90f0d6ddef6280f8d750fc247a90612710fe) | [`0x116a4770…927d`](https://sepolia.basescan.org/tx/0x116a4770ff18dbfafe8fbf00fb05c42cd8e2ccf1225b50bab7c67bd1b2e1927d) | [`0x69426ffe…e581`](https://lasna.reactscan.net/tx/0x69426ffe364e1b327eba0c06499ced2d9218da8a0501b6b12cc323dbca6ee581) | [`0x8bedfb8f…66bf`](https://sepolia.basescan.org/tx/0x8bedfb8f4245b4b0d5628a8faf75e236dc72bd4dff5b0fbfef2f0255890066bf) | [`0xc1b6b5d2…a16f`](https://sepolia.basescan.org/tx/0xc1b6b5d2b44d79a17bf17ce9245602dcd3c3a00746cde39d0a8584589f35a16f) | 1 s | [exit 0](raw-outputs.md#saga-s3-recovered) |
| saga-s4-rolledback | `SagaRolledBack` | [`0x0c038457…d4ee`](https://sepolia.basescan.org/tx/0x0c038457d93905cc17e2d6ecf6b5d424c6cd8cb534ed51dc12fece0fb758d4ee), [`0xb3212482…a5fc`](https://sepolia.basescan.org/tx/0xb3212482aca354ce34ad620c5705d628f3591abd2b2cb491e0044d2ab32aa5fc) | [`0x140ad317…65db`](https://sepolia.basescan.org/tx/0x140ad317e5806e912b748a596dc96af052468f06937fc58560efce14813d65db) | [`0x8818905a…cda0`](https://lasna.reactscan.net/tx/0x8818905a9c11be526cfc1281071f7ced900b4880da736916c5e07e4c4a92cda0) | [`0xd223d5f6…f1f4`](https://sepolia.basescan.org/tx/0xd223d5f651639df8ca6cfac4dbba97ba6ee6ca59ff6fd0942b827bb8b098f1f4) | [`0x706eb706…52af`](https://sepolia.basescan.org/tx/0x706eb706a3493f668a239612d9495471e308947cac9fa9ca1fa9bcda5cbd52af) | 1 s | [exit 0](raw-outputs.md#saga-s4-rolledback) |
| saga-s5-recovered | `SagaRecovered` | [`0xe352ab69…6fc6`](https://sepolia.basescan.org/tx/0xe352ab69c0312f466b304701fe9b1dd8a360ddadb977f725ffdbe49fec606fc6), [`0x7708d7d3…4f3c`](https://sepolia.basescan.org/tx/0x7708d7d3e8d608189241e049c1b641c49be482c99b88791a186037fdfb154f3c) | [`0x8d7b96ef…5c08`](https://sepolia.basescan.org/tx/0x8d7b96ef9c627b45afcb81c79f6bfdbf4c6d3e2cce8586fbb5d1d4ae0a935c08) | [`0x2b02a7e1…6f82`](https://lasna.reactscan.net/tx/0x2b02a7e10f0ee7d49fd062561f80bacdb9701063e415d1267ab05c6903216f82) | [`0xdb38b209…3c54`](https://sepolia.basescan.org/tx/0xdb38b2092d213b8655f2f4439e78cc199b85efe1a5a755ab68c85b8f9f203c54) | [`0x9e1db449…3c5f`](https://sepolia.basescan.org/tx/0x9e1db44992f690a89378ba00ff1963944a55363d675e1b23eba40f998e823c5f) | 1 s | [exit 0](raw-outputs.md#saga-s5-recovered) |

Saga opens on Base Sepolia: s1 [`0x3c0d3fa5…22bc`](https://sepolia.basescan.org/tx/0x3c0d3fa583e606ce2c56ed544ddb3962d688c56faf14434af6a67198a04d22bc),
s2 [`0xbe4f3bfd…f087`](https://sepolia.basescan.org/tx/0xbe4f3bfd6232ca2dbd651944bf4924914081502f35bae881a4fb6981391af087),
s3 [`0x1f2d31f2…5856`](https://sepolia.basescan.org/tx/0x1f2d31f278d0a1665ca98fb07c0d31b1a01c13d5a13c8ed496f1997222375856),
s4 [`0xbde24bcc…3e09`](https://sepolia.basescan.org/tx/0xbde24bccf621c4ee135987f8a2b0cd01de1abc5eb4197ebffcd68046d03d3e09),
s5 [`0xd4408602…5b5b`](https://sepolia.basescan.org/tx/0xd4408602bc2807f1ef04dcb1591a211dcdbab1e6477ddd7f5ab9f42ed8f35b5b).

### Reclaim refused after the proof

In reclaim-after-proof-r3 the sponsor committed, the settlement happened, and the proof reached the gate. The run then
waited past `reclaimAfter` and sent the sponsor's `reclaim` as a real transaction. It reverted
`ReleasableByProof(bytes32,bytes32)` ([`0x7d33c834…086f`](https://sepolia.basescan.org/tx/0x7d33c834c0a820761c8d0069a4bd3bc10c40c445e4d09e57f7ba27859369086f)).
The beneficiary's release went through afterwards. A sponsor cannot take back a payout the event has earned.

| Commit | Origin (`settle`) | Reactive | Callback (`Proven`) | Release | Latency | evidence.sh |
|---|---|---|---|---|---|---|
| [`0x3f16b702…a6b4`](https://sepolia.basescan.org/tx/0x3f16b7022813e2fabc333ca31a00bdeebb824ef4ba39242ca1b9ac89fa1ea6b4) | [`0x44c8b1ef…20b4`](https://sepolia.etherscan.io/tx/0x44c8b1ef5ccd4b1fd4809ef8a7abebbad6f3042e3ecdebaae0140426ae7420b4) | [`0xebe3fb2e…7e81`](https://lasna.reactscan.net/tx/0xebe3fb2e6345b0a51c8bc4ab70cf47a6251c7cdedab0042a838284b3209c7e81) | [`0x1872cb4a…0b04`](https://sepolia.basescan.org/tx/0x1872cb4a8dc253811a9a1d53130fbde1166eb62e9a34e2faf34406f9ad340b04) | [`0xad3e4c5f…c54e`](https://sepolia.basescan.org/tx/0xad3e4c5f87b2f045b4255b300316f4568b8a0c5ed8f9d5196fd86fe83ccac54e) | 2 s | [exit 0](raw-outputs.md#reclaim-after-proof-r3) |

### Reclaim when no event comes

Three runs recorded a commit and no origin step. Each commitment had no proof on the gate (`releasingProofOf` returned
0), and the sponsor reclaimed it after `reclaimAfter`.

| Run | Commit | Reclaim |
|---|---|---|
| settle-n2 | [`0x4de638c5…1150`](https://sepolia.basescan.org/tx/0x4de638c52be7faf805c788c3605406274f6096ce8f0c17394588e7f189951150) | [`0x39f2afdc…b604`](https://sepolia.basescan.org/tx/0x39f2afdc9d8c4abaca30e665acafacece1c581935863b164e7dce104ca0fb604) |
| reclaim-after-proof-r1 | [`0xfef5921a…4c54`](https://sepolia.basescan.org/tx/0xfef5921a24c670303935d6b9a32e3c13cfc616becbe2c7bd483d9f8cb3d84c54) | [`0xcf09d900…ad76`](https://sepolia.basescan.org/tx/0xcf09d9001b383522df1ab8338bd91ad93476f6e0bdec9afcd1b3f38a2c43ad76) |
| reclaim-after-proof-r2 | [`0xa4a1c317…0f98`](https://sepolia.basescan.org/tx/0xa4a1c317a2530784be622ccab213e5ad31b5b566536459f12de9a406b1080f98) | [`0xe225f850…d3bf`](https://sepolia.basescan.org/tx/0xe225f850d293c3589f8a6fdce6367b1f3b28bc2c5f8388ed14a4827ab630d3bf) |

## Freeze runs

### Guardian decision

A guardian's `trip` on Sepolia freezes a vault on Base Sepolia through the `BreakerWatch` on Lasna. Unfreezing is local
to Base Sepolia and timelocked: `requestUnfreeze`, then `executeUnfreeze` 600 s later.

**breaker-b1.** Origin block to freeze block: 1 s.

| Step | Chain | Tx |
|---|---|---|
| `trip` from a non-guardian (attack, reverted) | Ethereum Sepolia | [`0x70a14986…6676`](https://sepolia.etherscan.io/tx/0x70a14986fe7ffa0f275e63df38bf5eeb09316a47375fa80d1ac232fd043b6676) |
| `trip(scope, reason)` by the guardian | Ethereum Sepolia | [`0x492f54f9…882c`](https://sepolia.etherscan.io/tx/0x492f54f9f2d2f3427297257bebd6aca4ecf05d98de86e2e15f7bce14a09c882c) |
| freeze callback through the callback proxy | Base Sepolia | [`0x34493d38…bfb0`](https://sepolia.basescan.org/tx/0x34493d38d5b77c9d4cbc6eb86c8f3146ee5383b62d8f3b75ffdb78a2c82ebfb0) |
| `withdraw` while frozen (attack, reverted) | Base Sepolia | [`0x51814234…1742`](https://sepolia.basescan.org/tx/0x5181423488a1d71535c847098cbb529f3792e38940bcb2028af0461ad36f1742) |
| `requestUnfreeze` (starts the 600 s timelock) | Base Sepolia | [`0x8eea9c8d…3f78`](https://sepolia.basescan.org/tx/0x8eea9c8d1f5f2a9a38b316f6d3da7f3148fed9a05cd86cb8ec9f41a587d43f78) |
| `executeUnfreeze` (vault open again) | Base Sepolia | [`0x3cb0022e…dad4`](https://sepolia.basescan.org/tx/0x3cb0022eecfb964d3b5370a9e8075ef6cff24ae5484efbbbcb22ba220c30dad4) |

**breaker-b2.** The same flow on the reopened vault, with a fresh deposit of 2,000,000 units (2 tUSD). Origin block to
freeze block: 2 s.

| Step | Chain | Tx |
|---|---|---|
| `trip` from a non-guardian (attack, reverted) | Ethereum Sepolia | [`0xce9958d5…ed5b`](https://sepolia.etherscan.io/tx/0xce9958d51e70ebacbf1bb45495b8a80a3fd4f470f782db7faeb8c124889ded5b) |
| `deposit` 2 tUSD into the vault | Base Sepolia | [`0x3dd6e7ed…3ffe`](https://sepolia.basescan.org/tx/0x3dd6e7eddaabce4d4f8690eb149a70563baf8fe7c402db09471c04e75fa23ffe) |
| `trip(scope, reason)` by the guardian | Ethereum Sepolia | [`0x14100430…9d79`](https://sepolia.etherscan.io/tx/0x14100430b1f99ae6e38e4452a381cd9f6acaa3d1a3729f58c4e02d6d34959d79) |
| freeze callback through the callback proxy | Base Sepolia | [`0xec214bc5…e2bd`](https://sepolia.basescan.org/tx/0xec214bc59c7a0b84aca84bf100cd18c3c0a1e689c50a95b207280db0c741e2bd) |
| `withdraw` while frozen (attack, reverted) | Base Sepolia | [`0x328f1cec…06c0`](https://sepolia.basescan.org/tx/0x328f1cecd5208b2fdac7748d33cb27ff04ac65d690be17edee5ad159a85406c0) |
| `requestUnfreeze` (starts the 600 s timelock) | Base Sepolia | [`0x29e6b394…5842`](https://sepolia.basescan.org/tx/0x29e6b394e78251763696a9fd0f9eacd8f82dfb60b544707460e397076bfd5842) |
| `executeUnfreeze`, 1,035 s after the request (vault open again) | Base Sepolia | [`0x0ba057d0…fc24`](https://sepolia.basescan.org/tx/0x0ba057d09f2a3d821fe4057454436a59c86e71aaf9203d655d9ad9815f47fc24) |

### Automatic detection

**detection-d1.** A `Withdrawal` metric over the per-event cap sent a freeze with no human decision. Origin block to
freeze callback: 2 s. The vault was already frozen by a check made at deployment, so detection-d2 repeats the run from an
open vault.

| Step | Chain | Tx |
|---|---|---|
| `emitWithdrawal` from a non-owner (attack, reverted) | Ethereum Sepolia | [`0x23ba7e31…0ce3`](https://sepolia.etherscan.io/tx/0x23ba7e3109ec5c63bee3857bb091fe312abc120c97c92bf68cce084c9fb00ce3) |
| `emitWithdrawal(…, 2,500,000)` by the owner, over the 1,000,000 cap | Ethereum Sepolia | [`0xf1b355a0…a06b`](https://sepolia.etherscan.io/tx/0xf1b355a04fe5a0995d58307c1a8d7e8de683bda302b8d1554889e9fca186a06b) |
| freeze callback | Base Sepolia | [`0xf8811d1b…3cde`](https://sepolia.basescan.org/tx/0xf8811d1b7fa065b6e1e35425244ad7bdaad502255df52e1ce2d3684d16773cde) |

After the trip the detector was latched (`latched()` true on Lasna). A latched detector does not trip again until its
owner calls `rearm`.

**detection-d2.** The full cycle from an open vault: unfreeze through the timelock, rearm the detector, show that a
metric under the cap does nothing, then show that one over the cap freezes the vault. Origin block to freeze callback:
2 s.

| Step | Chain | Tx |
|---|---|---|
| `requestUnfreeze` on the detection vault | Base Sepolia | [`0xd6a9a9a5…cb08`](https://sepolia.basescan.org/tx/0xd6a9a9a53aa585964f1a3d2abb000456b833ae3df96ed870ddd57b41a65ecb08) |
| `executeUnfreeze`, 832 s after the request (`isFrozen` false) | Base Sepolia | [`0x4052fcb1…da65`](https://sepolia.basescan.org/tx/0x4052fcb16e471f4980d6d46d53603553712528eaa915ffd918efb0c73aa4da65) |
| `rearm` the detector (`latched()` false) | Reactive Lasna | [`0x8dc0b119…baab`](https://lasna.reactscan.net/tx/0x8dc0b1191c18a4a66e32f0cc2cf73425f8a3904ed756e16c494288cabd30baab) |
| **Control:** `emitWithdrawal(…, 500,000)`, under the 1,000,000 cap. After 75 s: `latched()` false, `isFrozen` false | Ethereum Sepolia | [`0x3eacfa0c…4647`](https://sepolia.etherscan.io/tx/0x3eacfa0c6a1e7dd9d7641bc36f3d7b6649cfff20a5520319dbab5d89a2f24647) |
| `emitWithdrawal` from a non-owner (attack, reverted) | Ethereum Sepolia | [`0xcf51dd7e…c90d`](https://sepolia.etherscan.io/tx/0xcf51dd7e2eaa56030e8559efcd5cf2be1877bf00acac6ef3bdbfa19ad52ec90d) |
| `emitWithdrawal(…, 3,000,000)` by the owner, over the cap | Ethereum Sepolia | [`0xb3b32fca…cdb5`](https://sepolia.etherscan.io/tx/0xb3b32fca61586e705134c0d0875c788f2236242184eb70eba610f50f8b0dcdb5) |
| detector trip | Reactive Lasna | [`0x7634b9ab…069f`](https://lasna.reactscan.net/tx/0x7634b9ab729b4c0e7ab7302648876a10d1918ad3c701728d7c7f40e7ec5e069f) |
| freeze callback (`isFrozen` true; the detector latched 12 s after the script sent the metric) | Base Sepolia | [`0xb65107ee…25eb`](https://sepolia.basescan.org/tx/0xb65107ee6b0e27d38b144d6463d0afc984e3a7be0d5ee6c40f1b27e2802e25eb) |
| `requestUnfreeze` after the run | Base Sepolia | [`0xea34a547…028b`](https://sepolia.basescan.org/tx/0xea34a54716ef55f31f5806f4a9bdceda740f960cc3d371699761fbc95971028b) |
| `executeUnfreeze` after the timelock (vault open again) | Base Sepolia | [`0x41e91502…249b`](https://sepolia.basescan.org/tx/0x41e91502921c7da0788da697651b2e58329d2b08eecd0f48fb5b980ee80b249b) |
| `rearm` after the run (detector armed again) | Reactive Lasna | [`0x60de746d…b711`](https://lasna.reactscan.net/tx/0x60de746d0de23f8d903c0bbfe3924a848c41e365e5e8a47eae1954a42e75b711) |

75 s is several times the 12 s the detector took to latch in both over-cap runs, so the control shows the cap
held, not a slow delivery.

## Clearing epochs

Participants: A is the deployer; B and C are two other keystores of the same operator. Each debtor deposited and then
registered, and the vault locked the amount at registration. The clearer closed the epoch, the `ClearingEngine` on Lasna
netted it, and the `SettlementVault` settled only the net. Amounts in tUSD.

| Epoch | Debts | Gross | Net moved | Free after (A / B / C) | Close tx | Settlement callback |
|---|---|---|---|---|---|---|
| 0 | A→B 100, B→C 80, C→A 60 | 240 | 40 | 60 / 100 / 80 | [`0x9b9d9916…0773`](https://sepolia.basescan.org/tx/0x9b9d99160ba91e4e071c98285b2df2d9ae16b7949f998e6bc9a515a6ce790773) | [`0x6f0b0b52…eab1`](https://sepolia.basescan.org/tx/0x6f0b0b525985546f0cfcb1147fcaeda7dcf560984bf800ad0cd82d139e76eab1) |
| 1 | A→B 50, B→A 20 | 70 | 30 | 80 / 150 / 80 | [`0x50dfae66…861b`](https://sepolia.basescan.org/tx/0x50dfae66b215eda784ca0bf1bfeebd5f15d124eb8666c5508d0076d33f20861b) | [`0xe745ab7c…6672`](https://sepolia.basescan.org/tx/0xe745ab7c0bfadc4719595f9f9a3d25d80cba793dd951423bd1a8f90b96ed6672) |
| 2 | A→B 30, A→C 20, B→C 10 | 60 | 50 | 80 / 180 / 110 | [`0x732c5979…8751`](https://sepolia.basescan.org/tx/0x732c59799d8b670298bcaaf456ec6981427e2490e4a5a7f924cdb096efab8751) | [`0xd1498bdd…78d8`](https://sepolia.basescan.org/tx/0xd1498bddd1d11c27df3945b974860e222f623a1548691b35c8ffeb7cc9e278d8) |

"Net moved" is the sum of the positive net positions, computed from the debts. The free balances were read back by the
run. After each epoch the engine reported `cleared` true and `failed` false, and nothing stayed locked. Close to
settlement callback: 1 s each.

## Attacks sent on-chain

Each attempt below was sent as a real transaction, mined, and reverted. The reason was decoded by replaying the same
call at the block before and matching the 4-byte selector against the contracts' custom errors.

| Run | Attempt | Reverted with | Transaction |
|---|---|---|---|
| settle-n1 | release the same commitment a second time | `NotFunded(bytes32,uint8)` | [`0xaa40c7f8…875d`](https://sepolia.basescan.org/tx/0xaa40c7f852745c2ab9e9d8c30bddeb573c41b76b4f1e2804c5e4728b813c875d) |
| settle-n3 | release the same commitment a second time | `NotFunded(bytes32,uint8)` | [`0x270e8a03…1cb0`](https://sepolia.basescan.org/tx/0x270e8a03cd0f075192e13714d7aad230b4646c695476f3b4d12c0325ffd31cb0) |
| saga-s1-recovered | release the commitment bound to the other saga outcome | `WrongOutcome(uint256,uint256)` | [`0xbdd75fc0…7d00`](https://sepolia.basescan.org/tx/0xbdd75fc0a9fc9f13573be825e9b55091bbf96f372c232c7afcb6eb57c9567d00) |
| saga-s2-rolledback | release the commitment bound to the other saga outcome | `WrongOutcome(uint256,uint256)` | [`0xdfacb4b7…671c`](https://sepolia.basescan.org/tx/0xdfacb4b72b31ddaee5528bd2f026dfa3d7228c461aff499ae71402b7b751671c) |
| saga-s3-recovered | release the commitment bound to the other saga outcome | `WrongOutcome(uint256,uint256)` | [`0xef56e801…29e5`](https://sepolia.basescan.org/tx/0xef56e801bae77f3480c6d91fd0855670aa4d6b32b24e41ba0996ae092e5329e5) |
| reclaim-after-proof-r3 | sponsor reclaims after `reclaimAfter`, with the proof already on the gate | `ReleasableByProof(bytes32,bytes32)` | [`0x7d33c834…086f`](https://sepolia.basescan.org/tx/0x7d33c834c0a820761c8d0069a4bd3bc10c40c445e4d09e57f7ba27859369086f) |
| breaker-b1 | trip the breaker from a non-guardian account | `NotGuardian(address)` | [`0x70a14986…6676`](https://sepolia.etherscan.io/tx/0x70a14986fe7ffa0f275e63df38bf5eeb09316a47375fa80d1ac232fd043b6676) |
| breaker-b1 | withdraw from the frozen vault | `Frozen(bytes32)` | [`0x51814234…1742`](https://sepolia.basescan.org/tx/0x5181423488a1d71535c847098cbb529f3792e38940bcb2028af0461ad36f1742) |
| detection-d1 | emit a metric event from a non-owner account | `NotOwner(address)` | [`0x23ba7e31…0ce3`](https://sepolia.etherscan.io/tx/0x23ba7e3109ec5c63bee3857bb091fe312abc120c97c92bf68cce084c9fb00ce3) |
| clearing-e0 | register a debt from an address with no deposit | `InsufficientBalance()` | [`0xd0d9e495…e967`](https://sepolia.basescan.org/tx/0xd0d9e4950d3ec3df120e72c1c9da298fda0418e1fc747a85bf3a347955dbe967) |
| clearing-e0 | register a debt of 2^200, above the ledger's `MAX_AMOUNT` (2^128 − 1) | `AmountTooLarge(uint256)` | [`0x76b45f99…f9d0`](https://sepolia.basescan.org/tx/0x76b45f990fc15adefc65e97bba6af45063070531efc97b89776b25ffc76df9d0) |
| clearing-e1 | register a debt of 2^200, above the ledger's `MAX_AMOUNT` (2^128 − 1) | `AmountTooLarge(uint256)` | [`0xb6edba78…0515`](https://sepolia.basescan.org/tx/0xb6edba782a426b588fe33d3273d2b89f2a4fe277bd6f654af12827ca824b0515) |
| clearing-e2 | register a debt of 2^200, above the ledger's `MAX_AMOUNT` (2^128 − 1) | `AmountTooLarge(uint256)` | [`0xcdf6d825…4948`](https://sepolia.basescan.org/tx/0xcdf6d825150e4d91817bd52095dc0ebc847d6486508bcb4e06f1c8c404714948) |
| settle-n4 | release the same commitment a second time | `NotFunded(bytes32,uint8)` | [`0x48ad4674…0416`](https://sepolia.basescan.org/tx/0x48ad46740758dfc79d7060ff763264c0802c25b92ba3d3dc5cc795484dff0416) |
| settle-n5 | release the same commitment a second time | `NotFunded(bytes32,uint8)` | [`0xd3d18585…ad35`](https://sepolia.basescan.org/tx/0xd3d185851d6664f633918a17df4193c851759b55050501f0a2b1b3a6d922ad35) |
| saga-s4-rolledback | release the commitment bound to the other saga outcome | `WrongOutcome(uint256,uint256)` | [`0x5576ccc1…7528`](https://sepolia.basescan.org/tx/0x5576ccc14beb399934300c40b8a7f7944d1c3e82b1541c19ab3a7db3cd117528) |
| settle-n6 | release the same commitment a second time | `NotFunded(bytes32,uint8)` | [`0xf6ae468a…b24d`](https://sepolia.basescan.org/tx/0xf6ae468a5c61948ff40366b21dc26189c6d82862879b5efa5e102d788651b24d) |
| saga-s5-recovered | release the commitment bound to the other saga outcome | `WrongOutcome(uint256,uint256)` | [`0xa8fa60b3…4e1d`](https://sepolia.basescan.org/tx/0xa8fa60b36d5baf68b9079f2d39df82ec448135267ce867ec35f05dfe25124e1d) |
| breaker-b2 | trip the breaker from a non-guardian account | `NotGuardian(address)` | [`0xce9958d5…ed5b`](https://sepolia.etherscan.io/tx/0xce9958d51e70ebacbf1bb45495b8a80a3fd4f470f782db7faeb8c124889ded5b) |
| breaker-b2 | withdraw from the frozen vault | `Frozen(bytes32)` | [`0x328f1cec…06c0`](https://sepolia.basescan.org/tx/0x328f1cecd5208b2fdac7748d33cb27ff04ac65d690be17edee5ad159a85406c0) |
| detection-d2 | emit a metric event from a non-owner account | `NotOwner(address)` | [`0xcf51dd7e…c90d`](https://sepolia.etherscan.io/tx/0xcf51dd7e2eaa56030e8559efcd5cf2be1877bf00acac6ef3bdbfa19ad52ec90d) |

## Re-verify

All read-only. `evidence.sh` reads historic balances, so it needs an RPC that serves archive state; the public endpoints
used here did.

```bash
# One release run on v1, read back hop by hop (settle-n1); a v2 run takes the v2 gate and watch, without --real-origins
script/evidence.sh --origin-chain sepolia --real-origins deployments/v1-origins.env \
  --origin-tx   0xd3fa5341edc6487b556b748073c578f3fffa425003ed176c3c234f42deb5622d \
  --reactive-tx 0xcf67a3b43a51fc1a4727b5043d8a28cc196fe58f02100f54820e974ac61a0ffc \
  --dest-tx     0x7d1e09da0b69332fbd826a1753ebc90dbfd13ae84c9b61bd051185e8fdf209c6 \
  --release-tx  0x99fa93176eba204254cc86449c95738c7f433614ab47cb873d28a93f920ccfa0 \
  --gate 0xFebD2ed534D6180fE77902C3A4DDd23B2AAc7BC5 --watch 0x6E6497DAd942B340807803B5a051812c79116187

# Regenerate SUMMARY.md and SUMMARY.json from the ledger (needs `forge build` for the error selectors)
python3 script/campaign-report.py

# Check every recorded binding and the watch's funding
script/preflight.sh all
```

The SDK's `verifyRun` makes the same checks from TypeScript ([Quickstart](../get-started/quickstart.md#verify)). The
system contract's `getCallbacks` stayed empty for every delivery, so both print it as a non-gating `NOTE`; delivery is
proven by the callback transaction going through the callback proxy.

Earlier runs: [Post-audit runs](post-audit.md) (2026-12-04, on the first origins) and
[Pre-audit runs](pre-audit.md) (2026-12-03).
