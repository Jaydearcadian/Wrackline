# Deployments

> Every address the SDK records, with explorer links, and the retired contracts.

Generated from [`packages/sdk/src/deployments.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/deployments.ts) at [`623e692`](https://github.com/Jaydearcadian/Wrackline/tree/623e692ad4aafb62aadfead41bb7ac7e9f67974a) (devtools-webapp, 2026-12-05).

`DEPLOYMENTS.recordedAt` is `2026-12-05` and `network` is `testnet`. Every address below is a testnet contract. None has had an independent audit. The same address can be a different contract on another chain (the same deployer nonce on each chain), so always open an address on the chain named in its row.

## Release stack

The origins are Wrackline's own contracts: SettlementDesk on Ethereum Sepolia and SagaDesk on Base Sepolia, both settling in TestUSD. One operator deployed and drives every contract here, so `DEPLOYMENTS.live.independent` is `false`. `gateDeployedAtBlock` is `67730074` (no gate log can be older).

| Contract | Chain | Address | SDK path |
|---|---|---|---|
| TestUSD (tUSD, 6 decimals) (TestUSD, 6 decimals: what settlements pay in) | Ethereum Sepolia | [`0x0b2B5c9879590a7c36bdeA95C51900B4F86840EE`](https://sepolia.etherscan.io/address/0x0b2B5c9879590a7c36bdeA95C51900B4F86840EE) | `DEPLOYMENTS.live.sepolia.testUsd` |
| SettlementDesk (origin) | Ethereum Sepolia | [`0x2e8Df9faa9Ba703fa63fCF055c53E36105718376`](https://sepolia.etherscan.io/address/0x2e8Df9faa9Ba703fa63fCF055c53E36105718376) | `DEPLOYMENTS.live.sepolia.settlementDesk` |
| TestUSD (tUSD, 6 decimals) (TestUSD, 6 decimals: payouts, vaults, clearing) | Base Sepolia | [`0x0CDBe0EAAAfA57EB60Fb3F1a3A5eF82B080bCF38`](https://sepolia.basescan.org/address/0x0CDBe0EAAAfA57EB60Fb3F1a3A5eF82B080bCF38) | `DEPLOYMENTS.live.baseSepolia.testUsd` |
| SagaDesk (origin) | Base Sepolia | [`0xBBf2367212A3F9AD0E402343EF2394FcA5a468EF`](https://sepolia.basescan.org/address/0xBBf2367212A3F9AD0E402343EF2394FcA5a468EF) | `DEPLOYMENTS.live.baseSepolia.sagaDesk` |
| WracklineGate | Base Sepolia | [`0x019456E316cEb84FC733570fA567c34fb2E4d183`](https://sepolia.basescan.org/address/0x019456E316cEb84FC733570fA567c34fb2E4d183) | `DEPLOYMENTS.live.baseSepolia.gate` |
| WracklineWatch | Reactive Lasna | [`0x1D784B10677e87E3E934a3aa688E86fB536c382d`](https://lasna.reactscan.net/address/0x1D784B10677e87E3E934a3aa688E86fB536c382d) | `DEPLOYMENTS.live.lasna.watch` |

## Breaker: guardian decision

A guardian trips the scope on Sepolia; the watch on Lasna freezes it on Base Sepolia. Scope `0x6206d45f95ee719ca25e78c05b4b767a25b3e8f069502e3fca2a1663248f9f40`.

| Contract | Chain | Address | SDK path |
|---|---|---|---|
| GuardianController | Ethereum Sepolia | [`0x82011457639FB52Ca248239F01EdAAe3DccF5693`](https://sepolia.etherscan.io/address/0x82011457639FB52Ca248239F01EdAAe3DccF5693) | `DEPLOYMENTS.breaker.sepolia.controller` |
| BreakerWatch | Reactive Lasna | [`0xA5548e66c29Bc0A900fbb2EaAe6d18B5124cEdd6`](https://lasna.reactscan.net/address/0xA5548e66c29Bc0A900fbb2EaAe6d18B5124cEdd6) | `DEPLOYMENTS.breaker.lasna.watch` |
| BreakerReceiver | Base Sepolia | [`0x04584825dccA685a75878D50a8a6E456862d8d01`](https://sepolia.basescan.org/address/0x04584825dccA685a75878D50a8a6E456862d8d01) | `DEPLOYMENTS.breaker.baseSepolia.receiver` |
| FreezableVault | Base Sepolia | [`0xBB546d8626549c93977a046543596835fe311e31`](https://sepolia.basescan.org/address/0xBB546d8626549c93977a046543596835fe311e31) | `DEPLOYMENTS.breaker.baseSepolia.vault` |

## Breaker: automatic detection

A `Withdrawal` over the per-event cap on Sepolia trips the detector on Lasna. Scope `0xefd9ed71c42b3bbfb46fe72344016fde398a6347a845dbb1824bb9e0a6a41c50`.

| Contract | Chain | Address | SDK path |
|---|---|---|---|
| MetricEmitter (demo metric) | Ethereum Sepolia | [`0x4AF51cC98162507c5Af86Cd743027f62A07242Ad`](https://sepolia.etherscan.io/address/0x4AF51cC98162507c5Af86Cd743027f62A07242Ad) | `DEPLOYMENTS.detection.sepolia.metricEmitter` |
| DetectionWatch | Reactive Lasna | [`0xe5327f254394a0BDC40C3E29490387b3549A1Fc4`](https://lasna.reactscan.net/address/0xe5327f254394a0BDC40C3E29490387b3549A1Fc4) | `DEPLOYMENTS.detection.lasna.watch` |
| BreakerReceiver | Base Sepolia | [`0x8Df786e15ce39a30B82bF032aA028B9D10941D42`](https://sepolia.basescan.org/address/0x8Df786e15ce39a30B82bF032aA028B9D10941D42) | `DEPLOYMENTS.detection.baseSepolia.receiver` |
| FreezableVault | Base Sepolia | [`0x290f531E4094Df1E888d2dC996dAcabB69DaEb6d`](https://sepolia.basescan.org/address/0x290f531E4094Df1E888d2dC996dAcabB69DaEb6d) | `DEPLOYMENTS.detection.baseSepolia.vault` |

## Playground breaker

Anyone trips scope `0xe9316dcd04f19078075009aada8af63c0ba77ec38af366039bfa18afe9778a1b` through the PlaygroundTripper, at most once per 300 s, and anyone lifts it through the PlaygroundGuardian after the receiver's timelock. Its own stack, so it never touches the breakers above.

| Contract | Chain | Address | SDK path |
|---|---|---|---|
| GuardianController (playground) | Ethereum Sepolia | [`0xdd4C7e050518fE1FBDeb9D70bE0c6eF34b17d8dd`](https://sepolia.etherscan.io/address/0xdd4C7e050518fE1FBDeb9D70bE0c6eF34b17d8dd) | `DEPLOYMENTS.playground.sepolia.controller` |
| PlaygroundTripper (anyone trips, cooldown) | Ethereum Sepolia | [`0x4c377C7fB8dfF1f9a0ADA54eD58C5FF251F6c09A`](https://sepolia.etherscan.io/address/0x4c377C7fB8dfF1f9a0ADA54eD58C5FF251F6c09A) | `DEPLOYMENTS.playground.sepolia.tripper` |
| BreakerWatch (playground) | Reactive Lasna | [`0x51C6A7cF0D046834ADa682c0812f7218628f49CE`](https://lasna.reactscan.net/address/0x51C6A7cF0D046834ADa682c0812f7218628f49CE) | `DEPLOYMENTS.playground.lasna.watch` |
| BreakerReceiver (playground) | Base Sepolia | [`0x5C123A03fa7dA82d642d28788332de85C87e3B2e`](https://sepolia.basescan.org/address/0x5C123A03fa7dA82d642d28788332de85C87e3B2e) | `DEPLOYMENTS.playground.baseSepolia.receiver` |
| FreezableVault (playground) | Base Sepolia | [`0x29Bc6a6943C3b40E24a67d63EC8754FcE6818c15`](https://sepolia.basescan.org/address/0x29Bc6a6943C3b40E24a67d63EC8754FcE6818c15) | `DEPLOYMENTS.playground.baseSepolia.vault` |
| PlaygroundGuardian (anyone unfreezes) | Base Sepolia | [`0x71BCfe083D0A932B1536d6aeDb418a3533f802c7`](https://sepolia.basescan.org/address/0x71BCfe083D0A932B1536d6aeDb418a3533f802c7) | `DEPLOYMENTS.playground.baseSepolia.guardian` |

## Clearing

Ledger and settlement vault on Base Sepolia, engine on Lasna. `ledgerDeployedAtBlock` is `67681831` (no obligation log can be older).

| Contract | Chain | Address | SDK path |
|---|---|---|---|
| ObligationLedger | Base Sepolia | [`0x1954AFBDAd9e39FE71B5d3E2A8C0fDDAFC8f4A0D`](https://sepolia.basescan.org/address/0x1954AFBDAd9e39FE71B5d3E2A8C0fDDAFC8f4A0D) | `DEPLOYMENTS.clearing.baseSepolia.ledger` |
| SettlementVault | Base Sepolia | [`0xB431eA3223aeccd0DDbC8B526EFce2F5A4f2004E`](https://sepolia.basescan.org/address/0xB431eA3223aeccd0DDbC8B526EFce2F5A4f2004E) | `DEPLOYMENTS.clearing.baseSepolia.vault` |
| ClearingEngine | Reactive Lasna | [`0x85f3f2c7eE15C61ACe26489796553A44Fa3d0Fc8`](https://lasna.reactscan.net/address/0x85f3f2c7eE15C61ACe26489796553A44Fa3d0Fc8) | `DEPLOYMENTS.clearing.lasna.engine` |

## Reactive infrastructure

Not Wrackline contracts. The watches request callbacks with `callbackGasLimit` `400000`.

| Contract | Chain | Address | SDK path |
|---|---|---|---|
| Reactive system contract | Reactive Lasna | [`0x8888888888888888888888888888888888888888`](https://lasna.reactscan.net/address/0x8888888888888888888888888888888888888888) | `DEPLOYMENTS.infrastructure.system` |
| Callback proxy | Base Sepolia | [`0x476F44b11F5C942c58f4c8E3d0300E5710743585`](https://sepolia.basescan.org/address/0x476F44b11F5C942c58f4c8E3d0300E5710743585) | `DEPLOYMENTS.infrastructure.callbackProxy.baseSepolia` |
| Callback proxy | Ethereum Sepolia | [`0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4`](https://sepolia.etherscan.io/address/0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4) | `DEPLOYMENTS.infrastructure.callbackProxy.sepolia` |
| REACT faucet (send Sepolia ETH, at most 5 ETH per transaction) | Ethereum Sepolia | [`0x9b9BB25f1A81078C544C829c5EB7822d747Cf434`](https://sepolia.etherscan.io/address/0x9b9BB25f1A81078C544C829c5EB7822d747Cf434) | `DEPLOYMENTS.infrastructure.reactFaucetSepolia` |

## Retired: release stack v1

`RETIRED_DEPLOYMENTS.nativeV1` (recorded `2026-12-05`): the first SettlementDesk on Wrackline's own origins, with its watch and gate. Its obligation ids bound only the debtor and the label (audit O-01), so it was replaced. The native runs before the fix used it ([Native runs](../evidence/native.md)).

| Contract | Chain | Address | SDK path |
|---|---|---|---|
| SettlementDesk (origin) | Ethereum Sepolia | [`0x77564e496aA2a2fAD35851D6fb7c9F1160b3b637`](https://sepolia.etherscan.io/address/0x77564e496aA2a2fAD35851D6fb7c9F1160b3b637) | `RETIRED_DEPLOYMENTS.nativeV1.live.sepolia.settlementDesk` |
| WracklineGate | Base Sepolia | [`0xFebD2ed534D6180fE77902C3A4DDd23B2AAc7BC5`](https://sepolia.basescan.org/address/0xFebD2ed534D6180fE77902C3A4DDd23B2AAc7BC5) | `RETIRED_DEPLOYMENTS.nativeV1.live.baseSepolia.gate` |
| WracklineWatch | Reactive Lasna | [`0x6E6497DAd942B340807803B5a051812c79116187`](https://lasna.reactscan.net/address/0x6E6497DAd942B340807803B5a051812c79116187) | `RETIRED_DEPLOYMENTS.nativeV1.live.lasna.watch` |

## Retired: first origins

`RETIRED_DEPLOYMENTS.postAudit` (recorded `2026-12-04`): the audited contracts as first redeployed, watching the first settlement and saga origins. Kept so the [post-audit evidence](../evidence/post-audit.md) stays checkable. **Do not drive them with this SDK**: they watch origins and a token this SDK no longer describes.

| Contract | Chain | Address | SDK path |
|---|---|---|---|
| WracklineGate | Base Sepolia | [`0x116FaaCe9518EA4e42Fa6fEd50FC238A1a129B07`](https://sepolia.basescan.org/address/0x116FaaCe9518EA4e42Fa6fEd50FC238A1a129B07) | `RETIRED_DEPLOYMENTS.postAudit.live.baseSepolia.gate` |
| WracklineWatch | Reactive Lasna | [`0x5374c4dF49A5DfF4469e962Cd3b28867C5e528a2`](https://lasna.reactscan.net/address/0x5374c4dF49A5DfF4469e962Cd3b28867C5e528a2) | `RETIRED_DEPLOYMENTS.postAudit.live.lasna.watch` |
| GuardianController | Ethereum Sepolia | [`0xC8AAeb9Fb411F97B4002B3145340Ba1fD1A3c0Ee`](https://sepolia.etherscan.io/address/0xC8AAeb9Fb411F97B4002B3145340Ba1fD1A3c0Ee) | `RETIRED_DEPLOYMENTS.postAudit.breaker.sepolia.controller` |
| BreakerWatch | Reactive Lasna | [`0x8de9729922bfd84A594CEb6f711e5B8b22053D43`](https://lasna.reactscan.net/address/0x8de9729922bfd84A594CEb6f711e5B8b22053D43) | `RETIRED_DEPLOYMENTS.postAudit.breaker.lasna.watch` |
| BreakerReceiver | Base Sepolia | [`0xC1AbEF8861d0c7F1d2Beb14FB6d5faCC674a8799`](https://sepolia.basescan.org/address/0xC1AbEF8861d0c7F1d2Beb14FB6d5faCC674a8799) | `RETIRED_DEPLOYMENTS.postAudit.breaker.baseSepolia.receiver` |
| FreezableVault | Base Sepolia | [`0x5f5318f9957962A4B9e9bFaa9E1040CcE24CE757`](https://sepolia.basescan.org/address/0x5f5318f9957962A4B9e9bFaa9E1040CcE24CE757) | `RETIRED_DEPLOYMENTS.postAudit.breaker.baseSepolia.vault` |
| MetricEmitter (demo metric) | Ethereum Sepolia | [`0xDf3A3Fe263Cd8Fa42c556C388a0AE8Bef390ee6D`](https://sepolia.etherscan.io/address/0xDf3A3Fe263Cd8Fa42c556C388a0AE8Bef390ee6D) | `RETIRED_DEPLOYMENTS.postAudit.detection.sepolia.metricEmitter` |
| DetectionWatch | Reactive Lasna | [`0x616e693b880B3b6Ae171E5D14daAcF7bf91fB145`](https://lasna.reactscan.net/address/0x616e693b880B3b6Ae171E5D14daAcF7bf91fB145) | `RETIRED_DEPLOYMENTS.postAudit.detection.lasna.watch` |
| BreakerReceiver | Base Sepolia | [`0xE54B7edcb36bB2FB0913986659d1ee899740DF2B`](https://sepolia.basescan.org/address/0xE54B7edcb36bB2FB0913986659d1ee899740DF2B) | `RETIRED_DEPLOYMENTS.postAudit.detection.baseSepolia.receiver` |
| FreezableVault | Base Sepolia | [`0x797D12D1B14050a064451Ff784B2c1cFa713608e`](https://sepolia.basescan.org/address/0x797D12D1B14050a064451Ff784B2c1cFa713608e) | `RETIRED_DEPLOYMENTS.postAudit.detection.baseSepolia.vault` |
| ObligationLedger | Base Sepolia | [`0xF004A89c3a83C8d2Ced51f7e1A0e08BE8641A689`](https://sepolia.basescan.org/address/0xF004A89c3a83C8d2Ced51f7e1A0e08BE8641A689) | `RETIRED_DEPLOYMENTS.postAudit.clearing.baseSepolia.ledger` |
| SettlementVault | Base Sepolia | [`0x32FE7aCF97Ee5F1cA9E27eb680FfDfA57cBFFfdb`](https://sepolia.basescan.org/address/0x32FE7aCF97Ee5F1cA9E27eb680FfDfA57cBFFfdb) | `RETIRED_DEPLOYMENTS.postAudit.clearing.baseSepolia.vault` |
| ClearingEngine | Reactive Lasna | [`0xcD2dbDF36eb4f2Ae93592AFb0eDfdb63a8Aa3482`](https://lasna.reactscan.net/address/0xcD2dbDF36eb4f2Ae93592AFb0eDfdb63a8Aa3482) | `RETIRED_DEPLOYMENTS.postAudit.clearing.lasna.engine` |

## Retired: pre-audit deployments

`RETIRED_DEPLOYMENTS.preAudit` (recorded `2026-12-03`): the contracts of the first live runs, kept so the [pre-audit evidence](../evidence/pre-audit.md) stays checkable on an explorer. **Do not drive them with this SDK**: their ABIs differ and they carry the bugs listed in [Security](../learn/security.md).

| Contract | Chain | Address | SDK path |
|---|---|---|---|
| WracklineGate | Base Sepolia | [`0xab242cDf96b5826A495fD648c03e66713F265D92`](https://sepolia.basescan.org/address/0xab242cDf96b5826A495fD648c03e66713F265D92) | `RETIRED_DEPLOYMENTS.preAudit.live.baseSepolia.gate` |
| WracklineWatch | Reactive Lasna | [`0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271`](https://lasna.reactscan.net/address/0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271) | `RETIRED_DEPLOYMENTS.preAudit.live.lasna.watch` |
| WracklineGate (failure demo, Run E) | Base Sepolia | [`0x0119A8A24870Ce3C671233dC347458B10325340C`](https://sepolia.basescan.org/address/0x0119A8A24870Ce3C671233dC347458B10325340C) | `RETIRED_DEPLOYMENTS.preAudit.failureDemo.baseSepolia.gate` |
| WracklineWatch (failure demo, Run E) | Reactive Lasna | [`0xab242cDf96b5826A495fD648c03e66713F265D92`](https://lasna.reactscan.net/address/0xab242cDf96b5826A495fD648c03e66713F265D92) | `RETIRED_DEPLOYMENTS.preAudit.failureDemo.lasna.watch` |
| GuardianController | Ethereum Sepolia | [`0xcD2dbDF36eb4f2Ae93592AFb0eDfdb63a8Aa3482`](https://sepolia.etherscan.io/address/0xcD2dbDF36eb4f2Ae93592AFb0eDfdb63a8Aa3482) | `RETIRED_DEPLOYMENTS.preAudit.breaker.sepolia.controller` |
| BreakerWatch | Reactive Lasna | [`0x4CAc41C3e79A9c03fB24D9828e6028c9DCE7da77`](https://lasna.reactscan.net/address/0x4CAc41C3e79A9c03fB24D9828e6028c9DCE7da77) | `RETIRED_DEPLOYMENTS.preAudit.breaker.lasna.watch` |
| BreakerReceiver | Base Sepolia | [`0x39Cb6DAc813D5393B7e8Faeda07802Bd228f2b6D`](https://sepolia.basescan.org/address/0x39Cb6DAc813D5393B7e8Faeda07802Bd228f2b6D) | `RETIRED_DEPLOYMENTS.preAudit.breaker.baseSepolia.receiver` |
| FreezableVault | Base Sepolia | [`0x85f3f2c7eE15C61ACe26489796553A44Fa3d0Fc8`](https://sepolia.basescan.org/address/0x85f3f2c7eE15C61ACe26489796553A44Fa3d0Fc8) | `RETIRED_DEPLOYMENTS.preAudit.breaker.baseSepolia.vault` |
| MetricEmitter (demo metric) | Ethereum Sepolia | [`0xa321D59bFd7Df9664b1b196F6f39498130Fc888a`](https://sepolia.etherscan.io/address/0xa321D59bFd7Df9664b1b196F6f39498130Fc888a) | `RETIRED_DEPLOYMENTS.preAudit.detection.sepolia.metricEmitter` |
| DetectionWatch | Reactive Lasna | [`0x0197f535f1B2d03243e01F081D0C796223ad62Ee`](https://lasna.reactscan.net/address/0x0197f535f1B2d03243e01F081D0C796223ad62Ee) | `RETIRED_DEPLOYMENTS.preAudit.detection.lasna.watch` |
| BreakerReceiver | Base Sepolia | [`0x938572Fac88015EE5C3752D464D5355D12a871cD`](https://sepolia.basescan.org/address/0x938572Fac88015EE5C3752D464D5355D12a871cD) | `RETIRED_DEPLOYMENTS.preAudit.detection.baseSepolia.receiver` |
| FreezableVault | Base Sepolia | [`0x116e9c780f25e59e2548778201e3551450aBe5B8`](https://sepolia.basescan.org/address/0x116e9c780f25e59e2548778201e3551450aBe5B8) | `RETIRED_DEPLOYMENTS.preAudit.detection.baseSepolia.vault` |
| ObligationLedger | Base Sepolia | [`0x3fE7a43Da7FD805f42fad4Ad47B38eF9DDC643D5`](https://sepolia.basescan.org/address/0x3fE7a43Da7FD805f42fad4Ad47B38eF9DDC643D5) | `RETIRED_DEPLOYMENTS.preAudit.clearing.baseSepolia.ledger` |
| SettlementVault | Base Sepolia | [`0x7AE9D6887681B9187bC41627187306d65D62b40d`](https://sepolia.basescan.org/address/0x7AE9D6887681B9187bC41627187306d65D62b40d) | `RETIRED_DEPLOYMENTS.preAudit.clearing.baseSepolia.vault` |
| ClearingEngine | Reactive Lasna | [`0xa2509cd51B69da47837DfeF553231A3033efcB3B`](https://lasna.reactscan.net/address/0xa2509cd51B69da47837DfeF553231A3033efcB3B) | `RETIRED_DEPLOYMENTS.preAudit.clearing.lasna.engine` |
