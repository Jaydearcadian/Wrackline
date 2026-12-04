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
ok Wrackline (live) - Watching 3 origin events. 2 payouts released.
ok Breaker (guardian decision) - Armed. Vault open. 1 decisions seen.
warning Breaker (automatic detection) - The detector has tripped and is latched. It will not trip again until the owner re-arms it.
ok Clearing (multilateral netting) - 1 epoch(s) cleared, 0 failed. Epoch 1 open with 0 obligation(s) and 0 participant(s).
healthy: true [ 'ok watch-funded' ] events left: 15n
frozen: false
gross: 240n moved: 40n [ ... two payments of 20n from A ... ]
```

The detection breaker reads `warning` because Run Hb left it tripped and latched on purpose
([Evidence](page:evidence/post-audit#run-hb)). The ring is the same one as Run Ib: 240 owed, 40 moved.

## 3. Verify a recorded run {#verify}

`verifyRun` reads a whole release back from three chains and trusts nothing you pass. These are the hashes of Run 1b.

```js
import { createClients, verifyRun, DEPLOYMENTS } from "@wrackline/sdk";

const v = await verifyRun(createClients({ batch: true }), {
  originTx: "0x2cb25e1b6d6a847d860c42d4eae4e0995beb713aca94e755007f0849289f1998", // Cleara executeSettlement, Sepolia
  originChain: "sepolia",
  reactiveTx: "0x0b30e69db0651fb1300209a3b486de157e688d07957cdb285f552b41e530cb0f", // react() on Lasna
  destTx: "0xd487359920b4f0602f68f921ba2f1090037cece15a99faa3cd13c61f645813fb", // the callback: Proven
  releaseTx: "0xa71c1af75a8ce9aae3077d7c78755165d8a657a5c8854d638b4ea31bb1dc0fd9", // the release: Wracklined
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
`/talos`, `/cleara`, `/errors`, `/abis`.

## Next {#next}

- Write path: [prepare, simulate, sign in your own wallet, send](page:build/sdk#write).
- What the numbers mean: [Monitoring](page:build/monitoring).
- How the pieces fit: [How release works](page:learn/release).
