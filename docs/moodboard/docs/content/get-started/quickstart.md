---
title: Quickstart
kicker: Get started
description: Read the live testnet deployments with the SDK in about five minutes. Nothing here signs, sends or needs a key.
sources: docs/DEVELOPERS.md, packages/sdk/README.md
---

The SDK is not on npm yet: it will be published after an audit. Until then you build it from the repository, on the
`devtools-webapp` branch (it moves to `main` when PR #2 merges).

You need git and Node 22.12 or later to build the repository. The built SDK runs on Node 20 or later and in browsers.

## 1. Build the SDK {#build}

```bash
git clone --branch devtools-webapp https://github.com/Jaydearcadian/Wrackline.git
cd Wrackline
npm install
npm run build -w @wrackline/sdk
```

The repository is an npm workspace, so a script inside it can import `@wrackline/sdk` directly.

## 2. Read every component {#read}

Save this as `quickstart.mjs` in the repository root.

```js
import { createClients, monitorAll, diagnoseWatch, breaker, clearing, DEPLOYMENTS } from "@wrackline/sdk";

// Public testnet RPCs. batch: true groups reads, because Base Sepolia's public RPC answers bursts with HTTP 429.
const clients = createClients({ batch: true });

// 1. Every component at once. A component whose reads fail is "unknown", never healthy.
const report = await monitorAll(clients);
console.log("overall:", report.overall);
for (const c of report.components) console.log(c.status, c.name, "-", c.headline);

// 2. The release watch in detail: funding, debt, bindings.
const d = await diagnoseWatch(clients, DEPLOYMENTS.live.lasna.watch, DEPLOYMENTS.live.baseSepolia.gate);
console.log("healthy:", d.healthy, d.findings.map((f) => `${f.severity} ${f.code}`), "events left:", d.estimatedEventsRemaining);

// 3. Is the decision breaker's scope frozen on Base Sepolia?
const s = await breaker.getScopeState(clients, DEPLOYMENTS.breaker.baseSepolia.receiver, DEPLOYMENTS.breaker.scope);
console.log("frozen:", s.frozen);

// 4. Net a three-party ring offline, with the engine's own algorithm.
const [A, B, C] = ["0x00000000000000000000000000000000000000a1", "0x00000000000000000000000000000000000000b2", "0x00000000000000000000000000000000000000c3"];
const p = clearing.previewClearing([
  { debtor: A, creditor: B, amount: 100n },
  { debtor: B, creditor: C, amount: 80n },
  { debtor: C, creditor: A, amount: 60n },
]);
console.log("gross:", p.gross, "moved:", p.moved, p.payments);
```

```bash
node quickstart.mjs
```

One read, made while this page was written. Your statuses and numbers will differ.

```text
overall: warning
ok Wrackline (live) - Watching 3 origin events. 11 payouts released.
warning Breaker (guardian decision) - The guarded vault is FROZEN. Withdrawals revert until a local guardian unfreezes it.
warning Breaker (automatic detection) - The detector has tripped and is latched. It will not trip again until the owner re-arms it.
ok Clearing (multilateral netting) - 3 epoch(s) cleared, 0 failed. Epoch 3 open with 0 obligation(s) and 0 participant(s).
healthy: true [ 'ok watch-funded' ] events left: 21n
frozen: true
gross: 240n moved: 40n [ ... two payments of 20n from A ... ]
```

Both breakers read `warning` because the native runs left them that way on purpose: a breaker run freezes the decision
vault until its 600-second unfreeze timelock has run out, and a detection run trips and latches the detector
([Native runs](page:evidence/native#freeze)). A component whose reads fail shows `unknown` instead; Base Sepolia's public
RPC sometimes answers with HTTP 429, so run it again. The ring is the same one as clearing epoch 0: 240 owed, 40 moved.

## 3. Verify a recorded run {#verify}

`verifyRun` reads a whole release back from three chains and trusts nothing you pass. These are the hashes of the
native run settle-n1 ([Native runs](page:evidence/native#release)).

```js
import { createClients, verifyRun, DEPLOYMENTS } from "@wrackline/sdk";

const v = await verifyRun(createClients({ batch: true }), {
  originTx: "0xd3fa5341edc6487b556b748073c578f3fffa425003ed176c3c234f42deb5622d", // SettlementDesk settle, Sepolia
  originChain: "sepolia",
  reactiveTx: "0xcf67a3b43a51fc1a4727b5043d8a28cc196fe58f02100f54820e974ac61a0ffc", // react() on Lasna
  destTx: "0x7d1e09da0b69332fbd826a1753ebc90dbfd13ae84c9b61bd051185e8fdf209c6", // the callback: Proven
  releaseTx: "0x99fa93176eba204254cc86449c95738c7f433614ab47cb873d28a93f920ccfa0", // the release: Wracklined
  gate: DEPLOYMENTS.live.baseSepolia.gate,
  watch: DEPLOYMENTS.live.lasna.watch,
});
console.log(v.verified, v.origin); // true REAL ORIGIN
for (const r of v.rows) console.log(r.status, r.hop, r.detail);
```

`verified` is true only if no row is `FAIL` or `UNVERIFIED`. One `NOTE` row says the system contract's `getCallbacks`
record was empty: it never gates, because it stayed empty for deliveries that were otherwise proven.

## 4. Use it from your own project {#own-project}

Pack the SDK in the repository, then install the tarball and viem (a peer dependency, `^2.21.0`) in your project:

```bash
# in the Wrackline repository
npm pack -w @wrackline/sdk              # writes wrackline-sdk-0.1.0.tgz (prepack builds it first)

# in your project
npm install /path/to/Wrackline/wrackline-sdk-0.1.0.tgz viem
```

ESM and CommonJS are both shipped, each with its own types. Smaller imports: `@wrackline/sdk/breaker`, `/clearing`,
`/settlement`, `/saga`, `/errors`, `/abis`.

## Next {#next}

- Use the live contracts yourself, starting with test tUSD: [Try the live stack](page:get-started/try-it).
- Write path: [prepare, simulate, sign in your own wallet, send](page:build/sdk#write).
- What the numbers mean: [Monitoring](page:build/monitoring).
- How the pieces fit: [How release works](page:learn/release).
