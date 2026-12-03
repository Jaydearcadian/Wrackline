# Vendored origin sources

These four files are copied **unmodified** from the owner's repositories. They are vendored so the origin contracts
Wrackline watches can be rebuilt and redeployed reproducibly, with each project's own compiler settings
(`origins/foundry.toml`).

| File | Source repository | Commit | SHA-256 |
|---|---|---|---|
| `cleara/SettlementAdapterV2.sol` | `etvjay/Cleara` `contracts/source/settlement/SettlementAdapterV2.sol` | `514a353553e41edbe6ad278648e7bdd7db997d57` | `e89d158dfac2d2ccc18538a4b77b149799f743763090d796c342334f95059737` |
| `cleara/MockERC20.sol` | `etvjay/Cleara` `test/mocks/MockERC20.sol` | `514a353553e41edbe6ad278648e7bdd7db997d57` | `debfca58435badf3bce67891102dc9ace160df7b650bcbb0719947e85649959d` |
| `talos/TalosSagaVault.sol` | `etvjay/Talos` `contracts/src/TalosSagaVault.sol` | `0cb51b17a66e38162f1923ed10a8419a290adc24` | `03f2c29ac5ed0118a39162d09383012e0459e15009e4ff84decbd8a97143a8b7` |
| `talos/TestUsdc.sol` | `etvjay/Talos` `contracts/src/TestUsdc.sol` | `0cb51b17a66e38162f1923ed10a8419a290adc24` | `8a71534a0a2106a0358f0be0321a282b3bd187826ac969190c73279bcd8256da` |

Both repositories are MIT-licensed by their SPDX headers and are owned by the same person as this repository.
`origins/verify-vendor.sh` re-hashes these files and compares them with this table.

OpenZeppelin Contracts is a submodule at `origins/lib/openzeppelin-contracts`, pinned to **v5.6.1**, the version Cleara
pins in its `package.json`.

## What "real origin" means in this repository

A run using these is a run against the **owner's actual Cleara and Talos contract code**, freshly deployed for this
buildathon by the same operator. It is not a run against the earlier deployments listed in `docs/ORIGINS.md`, and
every evidence row must say which. It is also not independent: the same person controls Wrackline, Cleara and Talos.
