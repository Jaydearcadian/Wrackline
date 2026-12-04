# Deployments

> Every address the SDK records, with explorer links, and the retired pre-audit contracts.

Generated from [`packages/sdk/src/deployments.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/deployments.ts) at [`3725f67`](https://github.com/Jaydearcadian/Wrackline/tree/3725f67aca107c2b218ce78dc92f2d83b28a3737) (devtools-webapp, 2026-12-04).

`DEPLOYMENTS.recordedAt` is `2026-12-04` and `network` is `testnet`. Every address below is a testnet contract. None has had an independent audit. The same address can be a different contract on another chain (the same deployer nonce on each chain), so always open an address on the chain named in its row.

## Release stack

`DEPLOYMENTS.live.independent` is `false`: Cleara and Talos are the owner's unmodified code, deployed by the same operator who runs Wrackline. The origins were not redeployed after the audit.

| Contract | Chain | Address | SDK path |
|---|---|---|---|
| Cleara MockERC20 (18 decimals) | Ethereum Sepolia | [`0x705c29c04322C65a3F3DB742abf85d3288136b94`](https://sepolia.etherscan.io/address/0x705c29c04322C65a3F3DB742abf85d3288136b94) | `DEPLOYMENTS.live.sepolia.clearaMockToken` |
| Cleara SettlementAdapterV2 (origin) | Ethereum Sepolia | [`0x52Ee91dF05783B31d5a12a8636C350499FAb4316`](https://sepolia.etherscan.io/address/0x52Ee91dF05783B31d5a12a8636C350499FAb4316) | `DEPLOYMENTS.live.sepolia.clearaSettlementAdapter` |
| Talos TestUsdc (6 decimals, open mint, also the payout token) | Base Sepolia | [`0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271`](https://sepolia.basescan.org/address/0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271) | `DEPLOYMENTS.live.baseSepolia.talosTestUsdc` |
| Talos TalosSagaVault (origin) | Base Sepolia | [`0x3E371D82d91c9919A41d3e371eDF711acF207EFe`](https://sepolia.basescan.org/address/0x3E371D82d91c9919A41d3e371eDF711acF207EFe) | `DEPLOYMENTS.live.baseSepolia.talosSagaVault` |
| WracklineGate | Base Sepolia | [`0x116FaaCe9518EA4e42Fa6fEd50FC238A1a129B07`](https://sepolia.basescan.org/address/0x116FaaCe9518EA4e42Fa6fEd50FC238A1a129B07) | `DEPLOYMENTS.live.baseSepolia.gate` |
| WracklineWatch | Reactive Lasna | [`0x5374c4dF49A5DfF4469e962Cd3b28867C5e528a2`](https://lasna.reactscan.net/address/0x5374c4dF49A5DfF4469e962Cd3b28867C5e528a2) | `DEPLOYMENTS.live.lasna.watch` |

## Breaker: guardian decision

A guardian trips the scope on Sepolia; the watch on Lasna freezes it on Base Sepolia. Scope `0x6206d45f95ee719ca25e78c05b4b767a25b3e8f069502e3fca2a1663248f9f40`.

| Contract | Chain | Address | SDK path |
|---|---|---|---|
| GuardianController | Ethereum Sepolia | [`0xC8AAeb9Fb411F97B4002B3145340Ba1fD1A3c0Ee`](https://sepolia.etherscan.io/address/0xC8AAeb9Fb411F97B4002B3145340Ba1fD1A3c0Ee) | `DEPLOYMENTS.breaker.sepolia.controller` |
| BreakerWatch | Reactive Lasna | [`0x8de9729922bfd84A594CEb6f711e5B8b22053D43`](https://lasna.reactscan.net/address/0x8de9729922bfd84A594CEb6f711e5B8b22053D43) | `DEPLOYMENTS.breaker.lasna.watch` |
| BreakerReceiver | Base Sepolia | [`0xC1AbEF8861d0c7F1d2Beb14FB6d5faCC674a8799`](https://sepolia.basescan.org/address/0xC1AbEF8861d0c7F1d2Beb14FB6d5faCC674a8799) | `DEPLOYMENTS.breaker.baseSepolia.receiver` |
| FreezableVault | Base Sepolia | [`0x5f5318f9957962A4B9e9bFaa9E1040CcE24CE757`](https://sepolia.basescan.org/address/0x5f5318f9957962A4B9e9bFaa9E1040CcE24CE757) | `DEPLOYMENTS.breaker.baseSepolia.vault` |

## Breaker: automatic detection

A `Withdrawal` over the per-event cap on Sepolia trips the detector on Lasna. Scope `0xefd9ed71c42b3bbfb46fe72344016fde398a6347a845dbb1824bb9e0a6a41c50`.

| Contract | Chain | Address | SDK path |
|---|---|---|---|
| MetricEmitter (demo metric) | Ethereum Sepolia | [`0xDf3A3Fe263Cd8Fa42c556C388a0AE8Bef390ee6D`](https://sepolia.etherscan.io/address/0xDf3A3Fe263Cd8Fa42c556C388a0AE8Bef390ee6D) | `DEPLOYMENTS.detection.sepolia.metricEmitter` |
| DetectionWatch | Reactive Lasna | [`0x616e693b880B3b6Ae171E5D14daAcF7bf91fB145`](https://lasna.reactscan.net/address/0x616e693b880B3b6Ae171E5D14daAcF7bf91fB145) | `DEPLOYMENTS.detection.lasna.watch` |
| BreakerReceiver | Base Sepolia | [`0xE54B7edcb36bB2FB0913986659d1ee899740DF2B`](https://sepolia.basescan.org/address/0xE54B7edcb36bB2FB0913986659d1ee899740DF2B) | `DEPLOYMENTS.detection.baseSepolia.receiver` |
| FreezableVault | Base Sepolia | [`0x797D12D1B14050a064451Ff784B2c1cFa713608e`](https://sepolia.basescan.org/address/0x797D12D1B14050a064451Ff784B2c1cFa713608e) | `DEPLOYMENTS.detection.baseSepolia.vault` |

## Clearing

Ledger and settlement vault on Base Sepolia, engine on Lasna. `ledgerDeployedAtBlock` is `67411278` (no obligation log can be older).

| Contract | Chain | Address | SDK path |
|---|---|---|---|
| ObligationLedger | Base Sepolia | [`0xF004A89c3a83C8d2Ced51f7e1A0e08BE8641A689`](https://sepolia.basescan.org/address/0xF004A89c3a83C8d2Ced51f7e1A0e08BE8641A689) | `DEPLOYMENTS.clearing.baseSepolia.ledger` |
| SettlementVault | Base Sepolia | [`0x32FE7aCF97Ee5F1cA9E27eb680FfDfA57cBFFfdb`](https://sepolia.basescan.org/address/0x32FE7aCF97Ee5F1cA9E27eb680FfDfA57cBFFfdb) | `DEPLOYMENTS.clearing.baseSepolia.vault` |
| ClearingEngine | Reactive Lasna | [`0xcD2dbDF36eb4f2Ae93592AFb0eDfdb63a8Aa3482`](https://lasna.reactscan.net/address/0xcD2dbDF36eb4f2Ae93592AFb0eDfdb63a8Aa3482) | `DEPLOYMENTS.clearing.lasna.engine` |

## Reactive infrastructure

Not Wrackline contracts. The watches request callbacks with `callbackGasLimit` `400000`.

| Contract | Chain | Address | SDK path |
|---|---|---|---|
| Reactive system contract | Reactive Lasna | [`0x8888888888888888888888888888888888888888`](https://lasna.reactscan.net/address/0x8888888888888888888888888888888888888888) | `DEPLOYMENTS.infrastructure.system` |
| Callback proxy | Base Sepolia | [`0x476F44b11F5C942c58f4c8E3d0300E5710743585`](https://sepolia.basescan.org/address/0x476F44b11F5C942c58f4c8E3d0300E5710743585) | `DEPLOYMENTS.infrastructure.callbackProxy.baseSepolia` |
| Callback proxy | Ethereum Sepolia | [`0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4`](https://sepolia.etherscan.io/address/0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4) | `DEPLOYMENTS.infrastructure.callbackProxy.sepolia` |
| REACT faucet (send Sepolia ETH, at most 5 ETH per transaction) | Ethereum Sepolia | [`0x9b9BB25f1A81078C544C829c5EB7822d747Cf434`](https://sepolia.etherscan.io/address/0x9b9BB25f1A81078C544C829c5EB7822d747Cf434) | `DEPLOYMENTS.infrastructure.reactFaucetSepolia` |

## Earlier deployments found on-chain

Their operator keys are not held here, so they cannot be driven. `script/preflight.sh origins` reads them by default.

| Contract | Chain | Address | SDK path |
|---|---|---|---|
| Cleara SettlementAdapterV2 (earlier) | Ethereum Sepolia | [`0xD9cCCdDdFAf34b6F16dB33b934a03554813A7f6e`](https://sepolia.etherscan.io/address/0xD9cCCdDdFAf34b6F16dB33b934a03554813A7f6e) | `DEPLOYMENTS.preExisting.sepolia.clearaSettlementAdapter` |
| Talos TalosSagaVault (earlier) | Base Sepolia | [`0xF161e01Ff698b0ACF5A0471E0b058dF047E46294`](https://sepolia.basescan.org/address/0xF161e01Ff698b0ACF5A0471E0b058dF047E46294) | `DEPLOYMENTS.preExisting.baseSepolia.talosSagaVault` |
| Talos TestUsdc (earlier) | Base Sepolia | [`0x6a6097Ef738C67373310Cc3EEBd867B9423750a3`](https://sepolia.basescan.org/address/0x6a6097Ef738C67373310Cc3EEBd867B9423750a3) | `DEPLOYMENTS.preExisting.baseSepolia.talosTestUsdc` |

## Retired: pre-audit deployments

`PRE_AUDIT_DEPLOYMENTS` (recorded `2026-12-03`): the contracts of the first live runs, kept so the [pre-audit evidence](../evidence/pre-audit.md) stays checkable on an explorer. **Do not drive them with this SDK**: their ABIs differ and they carry the bugs listed in [Security](../learn/security.md).

| Contract | Chain | Address | SDK path |
|---|---|---|---|
| WracklineGate | Base Sepolia | [`0xab242cDf96b5826A495fD648c03e66713F265D92`](https://sepolia.basescan.org/address/0xab242cDf96b5826A495fD648c03e66713F265D92) | `PRE_AUDIT_DEPLOYMENTS.live.baseSepolia.gate` |
| WracklineWatch (6 decimals, open mint, also the payout token) | Reactive Lasna | [`0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271`](https://lasna.reactscan.net/address/0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271) | `PRE_AUDIT_DEPLOYMENTS.live.lasna.watch` |
| WracklineGate (failure demo, Run E) | Base Sepolia | [`0x0119A8A24870Ce3C671233dC347458B10325340C`](https://sepolia.basescan.org/address/0x0119A8A24870Ce3C671233dC347458B10325340C) | `PRE_AUDIT_DEPLOYMENTS.failureDemo.baseSepolia.gate` |
| WracklineWatch (failure demo, Run E) | Reactive Lasna | [`0xab242cDf96b5826A495fD648c03e66713F265D92`](https://lasna.reactscan.net/address/0xab242cDf96b5826A495fD648c03e66713F265D92) | `PRE_AUDIT_DEPLOYMENTS.failureDemo.lasna.watch` |
| GuardianController | Ethereum Sepolia | [`0xcD2dbDF36eb4f2Ae93592AFb0eDfdb63a8Aa3482`](https://sepolia.etherscan.io/address/0xcD2dbDF36eb4f2Ae93592AFb0eDfdb63a8Aa3482) | `PRE_AUDIT_DEPLOYMENTS.breaker.sepolia.controller` |
| BreakerWatch | Reactive Lasna | [`0x4CAc41C3e79A9c03fB24D9828e6028c9DCE7da77`](https://lasna.reactscan.net/address/0x4CAc41C3e79A9c03fB24D9828e6028c9DCE7da77) | `PRE_AUDIT_DEPLOYMENTS.breaker.lasna.watch` |
| BreakerReceiver | Base Sepolia | [`0x39Cb6DAc813D5393B7e8Faeda07802Bd228f2b6D`](https://sepolia.basescan.org/address/0x39Cb6DAc813D5393B7e8Faeda07802Bd228f2b6D) | `PRE_AUDIT_DEPLOYMENTS.breaker.baseSepolia.receiver` |
| FreezableVault | Base Sepolia | [`0x85f3f2c7eE15C61ACe26489796553A44Fa3d0Fc8`](https://sepolia.basescan.org/address/0x85f3f2c7eE15C61ACe26489796553A44Fa3d0Fc8) | `PRE_AUDIT_DEPLOYMENTS.breaker.baseSepolia.vault` |
| MetricEmitter (demo metric) | Ethereum Sepolia | [`0xa321D59bFd7Df9664b1b196F6f39498130Fc888a`](https://sepolia.etherscan.io/address/0xa321D59bFd7Df9664b1b196F6f39498130Fc888a) | `PRE_AUDIT_DEPLOYMENTS.detection.sepolia.metricEmitter` |
| DetectionWatch | Reactive Lasna | [`0x0197f535f1B2d03243e01F081D0C796223ad62Ee`](https://lasna.reactscan.net/address/0x0197f535f1B2d03243e01F081D0C796223ad62Ee) | `PRE_AUDIT_DEPLOYMENTS.detection.lasna.watch` |
| BreakerReceiver | Base Sepolia | [`0x938572Fac88015EE5C3752D464D5355D12a871cD`](https://sepolia.basescan.org/address/0x938572Fac88015EE5C3752D464D5355D12a871cD) | `PRE_AUDIT_DEPLOYMENTS.detection.baseSepolia.receiver` |
| FreezableVault | Base Sepolia | [`0x116e9c780f25e59e2548778201e3551450aBe5B8`](https://sepolia.basescan.org/address/0x116e9c780f25e59e2548778201e3551450aBe5B8) | `PRE_AUDIT_DEPLOYMENTS.detection.baseSepolia.vault` |
| ObligationLedger | Base Sepolia | [`0x3fE7a43Da7FD805f42fad4Ad47B38eF9DDC643D5`](https://sepolia.basescan.org/address/0x3fE7a43Da7FD805f42fad4Ad47B38eF9DDC643D5) | `PRE_AUDIT_DEPLOYMENTS.clearing.baseSepolia.ledger` |
| SettlementVault | Base Sepolia | [`0x7AE9D6887681B9187bC41627187306d65D62b40d`](https://sepolia.basescan.org/address/0x7AE9D6887681B9187bC41627187306d65D62b40d) | `PRE_AUDIT_DEPLOYMENTS.clearing.baseSepolia.vault` |
| ClearingEngine | Reactive Lasna | [`0xa2509cd51B69da47837DfeF553231A3033efcB3B`](https://lasna.reactscan.net/address/0xa2509cd51B69da47837DfeF553231A3033efcB3B) | `PRE_AUDIT_DEPLOYMENTS.clearing.lasna.engine` |
