# Wrackline

**Making something happen on one chain because of an event, a decision or a detection on another, through Reactive Network contracts. No bot, no server, no key.**

Track: **Every Second Counts** · Testnet only (Ethereum Sepolia, Base Sepolia, Reactive Lasna)

## The problem

Things that must happen across chains today depend on something that has to stay up: a bot that watches one chain and sends a transaction on another, a server holding a key, or a relayer you trust. When the bot is late or down, a vault that should have frozen keeps paying out, a payout waits for a human, and a clearing round never settles. Wrackline moves the watching into reactive contracts on Reactive Network, so the reaction is on-chain and automatic.

## How it works

1. An **origin event** happens on a chain (a guardian trips a breaker, a metric goes over its limit, a payment is made).
2. A **reactive contract on Reactive Lasna** is subscribed to it and reacts, with no signature from anyone.
3. A **callback** is delivered to the destination chain (Base Sepolia) through the callback proxy, where the Wrackline contract checks the sender and acts: it freezes a vault, records a proof, or settles a netting round.

The one thing a person signs is the origin action. In the freeze, the part that matters for time, nothing after it needs a signature.

## Key features

- **Freeze: a cross-chain circuit breaker for DeFi vaults.** A guardian's decision on Ethereum Sepolia, or a detector seeing a number over its limit, freezes a vault on Base Sepolia **1 to 2 seconds after the origin block** (origin block time to callback block time). Withdrawals then revert. Unfreezing is local to each chain and waits out a timelock, so a stolen key can't undo a freeze from far away. Any contract can opt in by inheriting `Guardable`.
- **Net: multilateral clearing.** People who owe each other register debts with collateral locked. When the round is closed, the reactive engine on Lasna works out the net positions and the vault settles only the differences. In the recorded run, **240 tUSD of debts settled by moving 40**.
- **Payout: money released by an event on another chain.** A sponsor locks a payout on Base Sepolia. A callback records the proof, and one release transaction pays the recipient. The proof is bound to the debtor, creditor, token and label, so a fake payment in the wrong token was delivered and proven and its release still reverted (`WrongKey`). If the event never comes, the sponsor reclaims after a deadline.
- **Tools for builders.** A TypeScript SDK, an MCP server for AI agents (39 tools) and an HTTP API (42 operations, OpenAPI) are on npm. None of them holds a key: every write comes back as an unsigned transaction for your own wallet.
- **A web app** where you connect a wallet, create a payout, trip the public playground breaker and watch each hop land. Each timeline step says who acts: you sign, the payer signs, automatic, or one click.

```
npm i @wrackline/sdk viem
npx -y @wrackline/mcp
npx -y @wrackline/api
```

## Tech stack

Solidity and Foundry (259 offline tests), Reactive Network (Lasna reactive contracts, callback proxy, `reactive-lib`), Ethereum Sepolia and Base Sepolia, TypeScript and viem, React, Vite, wagmi and RainbowKit, Hono (HTTP API), the Model Context Protocol SDK, Vitest (349 SDK/MCP/API tests and 141 app tests), Playwright and axe for browser checks, Vercel and npm.

## Hackathon requirements

- **Track:** Every Second Counts
- **Public repository:** https://github.com/Jaydearcadian/Wrackline
- **Live site:** https://wrackline-rosy.vercel.app (landing `/landing/`, app `/app/`, docs `/docs/`)
- **Demo video (under 3 minutes):** https://www.youtube.com/watch?v=REPLACE_WITH_YOUR_VIDEO_ID
- **Evidence:** every run was read back from the chains by a script. 11 release runs, 4 freeze runs, 3 clearing rounds, and 26 attack transactions, all of which reverted. Full record: https://github.com/Jaydearcadian/Wrackline/blob/main/docs/EVIDENCE.md

### Deployed contracts (testnet)

| Contract | Chain | Address |
|---|---|---|
| `SettlementDesk` (release stack v2) | Ethereum Sepolia | `0x2e8Df9faa9Ba703fa63fCF055c53E36105718376` |
| `WracklineWatch` (release stack v2) | Reactive Lasna | `0x1D784B10677e87E3E934a3aa688E86fB536c382d` |
| `WracklineGate` (release stack v2) | Base Sepolia | `0x019456E316cEb84FC733570fA567c34fb2E4d183` |
| `PlaygroundTripper` | Ethereum Sepolia | `0x4c377C7fB8dfF1f9a0ADA54eD58C5FF251F6c09A` |
| `PlaygroundGuardian` | Base Sepolia | `0x71BCfe083D0A932B1536d6aeDb418a3533f802c7` |
| `GuardianController` | Ethereum Sepolia | `0x82011457639FB52Ca248239F01EdAAe3DccF5693` |
| `BreakerWatch` | Reactive Lasna | `0xA5548e66c29Bc0A900fbb2EaAe6d18B5124cEdd6` |
| `BreakerReceiver` / `FreezableVault` | Base Sepolia | `0x04584825dccA685a75878D50a8a6E456862d8d01` / `0xBB546d8626549c93977a046543596835fe311e31` |
| `DetectionWatch` | Reactive Lasna | `0xe5327f254394a0BDC40C3E29490387b3549A1Fc4` |
| `ClearingEngine` | Reactive Lasna | `0x85f3f2c7eE15C61ACe26489796553A44Fa3d0Fc8` |
| `ObligationLedger` / `SettlementVault` | Base Sepolia | `0x1954AFBDAd9e39FE71B5d3E2A8C0fDDAFC8f4A0D` / `0xB431eA3223aeccd0DDbC8B526EFce2F5A4f2004E` |

The full list is in `docs/SUBMISSION.md` and in `DEPLOYMENTS` in the SDK.

### Full loops: origin event, reactive transaction, callback

| Run | Origin | Reactive (Lasna) | Callback (Base Sepolia) | Latency |
|---|---|---|---|---|
| Freeze, playground-p1 | [`0x53c80dc4…`](https://sepolia.etherscan.io/tx/0x53c80dc432b23a6d191aad15301f901f70f1ff19d371a981db2282655debda00) | [`0x8c5ae3c7…`](https://lasna.reactscan.net/tx/0x8c5ae3c78f5ca37386591af75a0c34f3028a889c587de358937db17b56b43978) | [`0x91994149…`](https://sepolia.basescan.org/tx/0x9199414917930d959096f51a986dbc003ee60bd5fe4d3c14b94ca6fbe8e7ac9f) (withdraw while frozen reverted [`0xb3f3b532…`](https://sepolia.basescan.org/tx/0xb3f3b532ae733c4123a9556601fd23facd7f726128b945fffe9368a37ccf2388)) | 1 s |
| Freeze, detection-d2 (no human decision) | [`0xb3b32fca…`](https://sepolia.etherscan.io/tx/0xb3b32fca61586e705134c0d0875c788f2236242184eb70eba610f50f8b0dcdb5) | [`0x7634b9ab…`](https://lasna.reactscan.net/tx/0x7634b9ab729b4c0e7ab7302648876a10d1918ad3c701728d7c7f40e7ec5e069f) | [`0xb65107ee…`](https://sepolia.basescan.org/tx/0xb65107ee6b0e27d38b144d6463d0afc984e3a7be0d5ee6c40f1b27e2802e25eb) (under-cap control, froze nothing: [`0x3eacfa0c…`](https://sepolia.etherscan.io/tx/0x3eacfa0c6a1e7dd9d7641bc36f3d7b6649cfff20a5520319dbab5d89a2f24647)) | 2 s |
| Net, clearing epoch 0 | close [`0x9b9d9916…`](https://sepolia.basescan.org/tx/0x9b9d99160ba91e4e071c98285b2df2d9ae16b7949f998e6bc9a515a6ce790773) | [`0x8ecb966a…`](https://lasna.reactscan.net/tx/0x8ecb966afd801b4f78eff16425ad34ae70c791d9eabb9eca0c8659ed5fd5ec91) | [`0x6f0b0b52…`](https://sepolia.basescan.org/tx/0x6f0b0b525985546f0cfcb1147fcaeda7dcf560984bf800ad0cd82d139e76eab1) | 1 s |
| Payout, settle-n7 | [`0x1a3d1689…`](https://sepolia.etherscan.io/tx/0x1a3d168904aa212b72ea8a1399de280b73dd93a209a731266b3fd0c886328bcb) | [`0x767dda8f…`](https://lasna.reactscan.net/tx/0x767dda8f8865f231497f426e0c1f5f19be4dbfeba53411ba7bfdf851c336728e) | [`0x6cc19cac…`](https://sepolia.basescan.org/tx/0x6cc19cacf37cd30d202b77571f3072078dfea7187c8cfda4a26dd40e2ddbadb5), release [`0xc5cd3d06…`](https://sepolia.basescan.org/tx/0xc5cd3d06624db381d4411a4023403f2486d9b12f12b9ee6940c679c2040bdc55) | 2 s |
| Payout, saga-s6 | [`0x9f659c56…`](https://sepolia.basescan.org/tx/0x9f659c56bc850cd008dd4ee2deccf15e30697835318d934b7b98d50d125e002b) | [`0x0bab2a34…`](https://lasna.reactscan.net/tx/0x0bab2a34fa18e0dbccf64b65f3476f7c178452b76fabf74b33ae5103be4a9c9f) | [`0x76457d21…`](https://sepolia.basescan.org/tx/0x76457d2148235d5aa90c1cccd92ff6bb76bb96581b173616a0a26acba52a3435), release [`0xf9090f91…`](https://sepolia.basescan.org/tx/0xf9090f91ef4f6304b4157ad8791a637263ea873d24bdd5dbfab730c4604d29c5) | 1 s |
| Payout refused, fake-settlement-f1 | fake [`0x50f8e492…`](https://sepolia.etherscan.io/tx/0x50f8e492118cb487b6f8b6f207106d921d0be005d531dbe54a33038c57badc90) | [`0xf9d16cbf…`](https://lasna.reactscan.net/tx/0xf9d16cbfc7d77518e83f8a3858a90d743ca35f977f1cff2e4c33a10c77be3d8f) | [`0x5daf2315…`](https://sepolia.basescan.org/tx/0x5daf23152741001ed40b5d4492a60016f76e5d10a0974bbe72890429980e1858), fake release reverted [`0xbf9dc146…`](https://sepolia.basescan.org/tx/0xbf9dc1464b0f2736fde6bc779d4da47891a2ea806daf3925ac05be597cd4dddc), real release [`0x3730fc7d…`](https://sepolia.basescan.org/tx/0x3730fc7dadf3ba3a58d7474923c33578d492439844ae89aa0b5451e6cc3582f1) | 1 s |

All recorded on 2026-12-05. Latency is the destination block's timestamp minus the origin block's timestamp. It starts when the origin transaction is mined, so it leaves out the time to get that transaction into a block (an Ethereum Sepolia block takes about 12 seconds).

## Honest limits

- **Testnet only and unaudited.** Do not use it with real funds.
- **The origin contracts are our own demos** (`SettlementDesk`, `SagaDesk`, the metric emitter), deployed and driven by one operator. They are not independent systems.
- **The gate trusts Reactive's log delivery.** It does not verify the origin event itself.
- **A payout's release is a separate transaction** after the callback. Anyone can send it, but nothing sends it automatically.
- **The video uses the live app and the recorded runs.** It is not a live wallet session.

## Links

- Code: https://github.com/Jaydearcadian/Wrackline
- Site, app and docs: https://wrackline-rosy.vercel.app
- npm: `@wrackline/sdk`, `@wrackline/mcp`, `@wrackline/api`
