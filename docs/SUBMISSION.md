# Submission

> **Updated after the submission (2026-12-05, evening).** What was submitted is tagged
> [`submitted-2026-12-05`](https://github.com/Jaydearcadian/Wrackline/tree/submitted-2026-12-05). `main` now also has v2:
> a gate that pays the matching commitments inside the callback (`WracklineGateAuto`, 16 more tests, first live run
> `auto-n1`), a freeze page with an on-chain stopwatch, and a landing page that leads with the freeze. The earlier gate,
> watch and every run below still exist and are unchanged: they are `releaseV2` in the SDK. The addresses and loops in
> this file are the ones submitted.

Reactive Omni Buildathon. Cutoff **2026-12-05 21:00 WAT (20:00 UTC)**.

## Checklist

- [ ] Track chosen on the DoraHacks form (recommendation below)
- [x] `main` contains the code, the site and this file (PR #3 merged)
- [x] Site deployed on Vercel: https://wrackline-rosy.vercel.app (landing `/landing/`, app `/app/`, docs `/docs/`)
- [ ] Site URL pasted into the DoraHacks form
- [ ] Video recorded, under three minutes, uploaded, link pasted into the form
- [ ] Repository public: https://github.com/Jaydearcadian/Wrackline
- [x] Contract addresses and full-loop transaction hashes: below, and in `docs/EVIDENCE.md`
- [x] 11 release runs on 2026-12-05, each verified hop by hop by `script/evidence.sh` (exit 0)
- [x] 26 attack transactions sent on-chain, all reverted (`docs/evidence/native/SUMMARY.md`)
- [x] SDK, MCP server and API installable from GitHub: `releases/v0.1.0/`

## Track

**Recommended: Every Second Counts.** The freeze is the one job with no human step after the origin event: the reactive
contract on Lasna sees it and the callback freezes the vault on Base Sepolia. Origin block to callback block was 1 to 2
seconds over the freeze runs (`docs/EVIDENCE.md`), with a below-cap control that froze nothing.

What the number does and does not cover. It starts when the origin transaction is mined and ends when the callback is
mined. It leaves out the time to get the origin transaction into a block (an Ethereum Sepolia block takes about 12
seconds), so a user who sends a transaction waits longer than 1 to 2 seconds. The loop that fits the brief's chains
exactly is SagaDesk (Base Sepolia origin, Lasna, Base Sepolia callback). The detection and guardian freezes start on
Ethereum Sepolia, which the brief does not list. The vault and the metric are our own demo contracts.

**Fallback: Set It and Forget It.** The payout is something a sponsor sets once and leaves, and it works on any chain
pair. The gap: after the callback records the proof, a separate `release` transaction pays out. Anyone can send it, but
nothing sends it automatically. Say so in the video.

**Not Reactive Meets AI.** The MCP server lets an agent use Wrackline, but no neural network runs alongside the
contracts.

## Deploy the site on Vercel

The site is static and prebuilt in `docs/moodboard`: the landing page, the docs and the app. `vercel.json` at the repo
root sets the output directory, skips install and build, redirects `/` to `/landing/` and sets the security headers
from `apps/web/public/_headers`.

1. https://vercel.com/new, then **Import** `Jaydearcadian/Wrackline`.
2. Leave **Root Directory** as `./`. Framework preset: **Other**. The build settings come from `vercel.json`.
3. **Deploy**. Production branch: `main`.
4. Open `/landing/`, `/app/` and `/docs/`. The app uses hash routes, so no rewrites are needed.

The HTTP API is not hosted. Anyone can run it with `npx -y <api tarball URL>` (see the API guide). The MCP server runs
locally over stdio, by design.

## Addresses

Testnet only. Deployer `0xE2959B9FE3a896545e0e19b254fd42C4f63AbF6e`.

| Contract | Chain | Address |
|---|---|---|
| `SettlementDesk` (release stack v2) | Ethereum Sepolia | `0x2e8Df9faa9Ba703fa63fCF055c53E36105718376` |
| `TestUSD` | Ethereum Sepolia | `0x0b2B5c9879590a7c36bdeA95C51900B4F86840EE` |
| `WracklineWatch` (release stack v2) | Reactive Lasna | `0x1D784B10677e87E3E934a3aa688E86fB536c382d` |
| `WracklineGate` (release stack v2) | Base Sepolia | `0x019456E316cEb84FC733570fA567c34fb2E4d183` |
| `SagaDesk` / `TestUSD` | Base Sepolia | `0xBBf2367212A3F9AD0E402343EF2394FcA5a468EF` / `0x0CDBe0EAAAfA57EB60Fb3F1a3A5eF82B080bCF38` |
| `PlaygroundTripper` | Ethereum Sepolia | `0x4c377C7fB8dfF1f9a0ADA54eD58C5FF251F6c09A` |
| `PlaygroundGuardian` | Base Sepolia | `0x71BCfe083D0A932B1536d6aeDb418a3533f802c7` |
| `GuardianController` | Ethereum Sepolia | `0x82011457639FB52Ca248239F01EdAAe3DccF5693` |
| `BreakerWatch` | Reactive Lasna | `0xA5548e66c29Bc0A900fbb2EaAe6d18B5124cEdd6` |
| `BreakerReceiver` / `FreezableVault` | Base Sepolia | `0x04584825dccA685a75878D50a8a6E456862d8d01` / `0xBB546d8626549c93977a046543596835fe311e31` |
| `MetricEmitter` | Ethereum Sepolia | `0x4AF51cC98162507c5Af86Cd743027f62A07242Ad` |
| `DetectionWatch` | Reactive Lasna | `0xe5327f254394a0BDC40C3E29490387b3549A1Fc4` |
| `BreakerReceiver` / `FreezableVault` (detection) | Base Sepolia | `0x8Df786e15ce39a30B82bF032aA028B9D10941D42` / `0x290f531E4094Df1E888d2dC996dAcabB69DaEb6d` |
| `ObligationLedger` / `SettlementVault` | Base Sepolia | `0x1954AFBDAd9e39FE71B5d3E2A8C0fDDAFC8f4A0D` / `0xB431eA3223aeccd0DDbC8B526EFce2F5A4f2004E` |
| `ClearingEngine` | Reactive Lasna | `0x85f3f2c7eE15C61ACe26489796553A44Fa3d0Fc8` |

The SDK carries the same table (`DEPLOYMENTS` in `packages/sdk/src/deployments.ts`).

## Full loops: origin event, reactive transaction, callback

| Run | Origin | Reactive (Lasna) | Callback | Then |
|---|---|---|---|---|
| Release: settle-n7, 2 s | Sepolia [`0x1a3d1689…`](https://sepolia.etherscan.io/tx/0x1a3d168904aa212b72ea8a1399de280b73dd93a209a731266b3fd0c886328bcb) | [`0x767dda8f…`](https://lasna.reactscan.net/tx/0x767dda8f8865f231497f426e0c1f5f19be4dbfeba53411ba7bfdf851c336728e) | Base Sepolia [`0x6cc19cac…`](https://sepolia.basescan.org/tx/0x6cc19cacf37cd30d202b77571f3072078dfea7187c8cfda4a26dd40e2ddbadb5) | release [`0xc5cd3d06…`](https://sepolia.basescan.org/tx/0xc5cd3d06624db381d4411a4023403f2486d9b12f12b9ee6940c679c2040bdc55) |
| Release: saga-s6, 1 s | Base Sepolia [`0x9f659c56…`](https://sepolia.basescan.org/tx/0x9f659c56bc850cd008dd4ee2deccf15e30697835318d934b7b98d50d125e002b) | [`0x0bab2a34…`](https://lasna.reactscan.net/tx/0x0bab2a34fa18e0dbccf64b65f3476f7c178452b76fabf74b33ae5103be4a9c9f) | Base Sepolia [`0x76457d21…`](https://sepolia.basescan.org/tx/0x76457d2148235d5aa90c1cccd92ff6bb76bb96581b173616a0a26acba52a3435) | release [`0xf9090f91…`](https://sepolia.basescan.org/tx/0xf9090f91ef4f6304b4157ad8791a637263ea873d24bdd5dbfab730c4604d29c5) |
| Release refused: fake-settlement-f1 | Sepolia fake [`0x50f8e492…`](https://sepolia.etherscan.io/tx/0x50f8e492118cb487b6f8b6f207106d921d0be005d531dbe54a33038c57badc90), real [`0x806bfb3e…`](https://sepolia.etherscan.io/tx/0x806bfb3eed350112d6c127d286dac4fdd5bdbf13282b9c757fb1afef222eebdd) | [`0xf9d16cbf…`](https://lasna.reactscan.net/tx/0xf9d16cbfc7d77518e83f8a3858a90d743ca35f977f1cff2e4c33a10c77be3d8f) | Base Sepolia [`0x5daf2315…`](https://sepolia.basescan.org/tx/0x5daf23152741001ed40b5d4492a60016f76e5d10a0974bbe72890429980e1858) | fake release reverted `WrongKey` [`0xbf9dc146…`](https://sepolia.basescan.org/tx/0xbf9dc1464b0f2736fde6bc779d4da47891a2ea806daf3925ac05be597cd4dddc); real release [`0x3730fc7d…`](https://sepolia.basescan.org/tx/0x3730fc7dadf3ba3a58d7474923c33578d492439844ae89aa0b5451e6cc3582f1) |
| Freeze: detection-d2, 2 s | Sepolia [`0xb3b32fca…`](https://sepolia.etherscan.io/tx/0xb3b32fca61586e705134c0d0875c788f2236242184eb70eba610f50f8b0dcdb5) | [`0x7634b9ab…`](https://lasna.reactscan.net/tx/0x7634b9ab729b4c0e7ab7302648876a10d1918ad3c701728d7c7f40e7ec5e069f) | Base Sepolia [`0xb65107ee…`](https://sepolia.basescan.org/tx/0xb65107ee6b0e27d38b144d6463d0afc984e3a7be0d5ee6c40f1b27e2802e25eb) | under-cap control froze nothing [`0x3eacfa0c…`](https://sepolia.etherscan.io/tx/0x3eacfa0c6a1e7dd9d7641bc36f3d7b6649cfff20a5520319dbab5d89a2f24647) |
| Freeze: playground-p1, 1 s | Sepolia [`0x53c80dc4…`](https://sepolia.etherscan.io/tx/0x53c80dc432b23a6d191aad15301f901f70f1ff19d371a981db2282655debda00) | [`0x8c5ae3c7…`](https://lasna.reactscan.net/tx/0x8c5ae3c78f5ca37386591af75a0c34f3028a889c587de358937db17b56b43978) | Base Sepolia [`0x91994149…`](https://sepolia.basescan.org/tx/0x9199414917930d959096f51a986dbc003ee60bd5fe4d3c14b94ca6fbe8e7ac9f) | withdraw while frozen reverted `Frozen` [`0xb3f3b532…`](https://sepolia.basescan.org/tx/0xb3f3b532ae733c4123a9556601fd23facd7f726128b945fffe9368a37ccf2388) |
| Net: clearing epoch 0, 1 s | Base Sepolia close [`0x9b9d9916…`](https://sepolia.basescan.org/tx/0x9b9d99160ba91e4e071c98285b2df2d9ae16b7949f998e6bc9a515a6ce790773) | [`0x8ecb966a…`](https://lasna.reactscan.net/tx/0x8ecb966afd801b4f78eff16425ad34ae70c791d9eabb9eca0c8659ed5fd5ec91) | Base Sepolia [`0x6f0b0b52…`](https://sepolia.basescan.org/tx/0x6f0b0b525985546f0cfcb1147fcaeda7dcf560984bf800ad0cd82d139e76eab1) | 240 tUSD of debts settled by moving 40 |

Latency is the destination block's timestamp minus the origin block's timestamp. Block clocks differ between chains by a second or so, so a Lasna block can read one second earlier than its origin block. Every run, with its `evidence.sh`
output: `docs/EVIDENCE.md`.

## DoraHacks text

**Name:** Wrackline

**One line:** A payout on Base Sepolia that a proof of an event on another chain releases, a cross-chain circuit
breaker, and multilateral netting, all driven by Reactive Network contracts.

**Description:**

Wrackline uses one reactive stack for three jobs.

- **Release.** A sponsor locks a payout on Base Sepolia and names the event that should release it: a settlement on
  Ethereum Sepolia or a saga outcome on Base Sepolia. A reactive contract on Lasna watches the origin. When the event is
  emitted, its callback records a proof on the gate, and the payout can be released to the beneficiary. Nobody runs a
  bot or a relayer. If the event never comes, the sponsor reclaims after a deadline. The proof is bound to the
  debtor, creditor, token and label, so a look-alike event can't release someone else's payout.
- **Freeze.** A guardian decision or an over-limit metric on one chain freezes a vault on another chain 1 to 2
  seconds later. Unfreezing is timelocked. Any contract can opt in by inheriting `Guardable`.
- **Net.** Debts registered on Base Sepolia are netted by a reactive contract on Lasna, and the vault settles only the
  net positions: 240 tUSD of debts were cleared by moving 40.

On 2026-12-05, on live testnets: 11 release runs, each checked hop by hop from the chains by a script; 4 freeze runs
and a below-limit control that froze nothing; 3 clearing epochs; 26 attack transactions, all reverted. Median latency
from the origin block to the callback block was 1 to 2 seconds.

It ships a web app (connect a wallet, create a payout, watch each hop land), a TypeScript SDK, an MCP server with 39
tools for AI agents, an HTTP API with an OpenAPI spec, and docs. Nothing in the tools holds a key: every write is
returned as an unsigned transaction for the user's wallet.

Limits: testnet only and unaudited. The origin contracts are Wrackline's own demo contracts and one operator deployed
everything. The gate trusts Reactive's log delivery; it does not verify the origin event itself. The release is a
separate transaction after the callback.

**Links:** repository https://github.com/Jaydearcadian/Wrackline · site https://wrackline-rosy.vercel.app · video `<video URL>` · evidence
https://github.com/Jaydearcadian/Wrackline/blob/main/docs/EVIDENCE.md

## Video script (under 3 minutes)

Record in the deployed app with a wallet on Sepolia and Base Sepolia that already holds test ETH. Keep the explorer
tabs for settle-n7 open as a fallback in case a live hop is slow.

| Time | Show | Say |
|---|---|---|
| 0:00 | Landing hero, then **Open the app** | "Wrackline lets an event on one chain move money or stop a contract on another, with no bot in between. Reactive Network does the watching." |
| 0:15 | App **Home**: every component's health | "These are the live contracts on three testnets. The app reads them straight from the chains." |
| 0:30 | **Create a payout**: beneficiary, amount, the settlement that releases it. Sign the commit | "I lock 1 tUSD on Base Sepolia. It releases only when this debtor settles with this creditor on Ethereum Sepolia." |
| 0:55 | **Make it happen**: send the settlement. The timeline fills in: origin, Lasna, callback | "The settlement is on Sepolia. The reactive contract on Lasna sees it and calls back to Base Sepolia." Click the Lasna and callback hashes |
| 1:30 | Release; the beneficiary balance goes up | "Now the payout can be released. Origin to callback took about two seconds." |
| 1:45 | **Freeze**, the playground: deposit, trip, try to withdraw | "Anyone can try the breaker. A trip on Sepolia freezes this vault on Base Sepolia about a second later. The withdrawal reverts." |
| 2:15 | **Proofs**: fake-settlement-f1 and the attack table | "A fake settlement was delivered and proven, and its release reverted WrongKey. 26 attacks, all reverted." |
| 2:35 | Landing **For builders** | "The same tools as an SDK, an MCP server for AI agents and an HTTP API. None of them holds a key." |
| 2:50 | Limits line in the FAQ | "Testnet only, unaudited, and the demo origins are ours." Stop |

## Claims you must not make

- That it guarantees recovery, or detects missed events.
- That the origins are independent systems.
- That the code is audited, safe for real funds, or production-ready.
- That `requested` means a callback was delivered.
