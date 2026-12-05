> Internal review report, 2026-12-04. Consolidated status: [../AUDIT.md](../AUDIT.md). Paths under `.tools/` refer to the reviewer's local scratch workspace and are not in the repository.

# Wrackline TypeScript SDK review (`packages/sdk`)

Scope: `packages/sdk` on branch `devtools-webapp` (HEAD `02b93ee`), viem 2.58.8, Node 22, TypeScript 5.9.3.
No source files were modified. Scratch probes are in `.tools/audit/sdk-scratch/`:

| Script | What it shows |
|---|---|
| `relay-probe.mjs` | Signs throwaway transactions with a random local key (nothing is broadcast) and runs them through `inspectSignedTransaction` / `simulateTransaction` |
| `logwalk-probe.mjs` | Stub-client runs of `findWracklined`, `getEpochObligations`, `previewClearing` |
| `abi-check.mjs`, `abi-fresh-partial.mjs` | ABI signatures used by every `prepare*`, overloads, error selector collisions, ABI freshness against `out/` |
| `spread-probe.mjs` | The documented `wallet.signTransaction({ ...preparedTx })` flow against a viem wallet client |
| `live-reads.mjs` | Read-only live checks (callback-proxy debt of receivers/vault, `monitorAll`) |
| `consumer/` | Packed tarball installed into a fake consumer: TS resolution modes, `require()`, esbuild bundle sizes |

Run each with `node <script>` from `wt-dev`.

Baseline: `npm run build` passes; `npx vitest run` gives 157 passed / 43 skipped offline; `WRACKLINE_LIVE=1 npx vitest run packages/sdk` gives 112 passed / 1 skipped (the `abis-fresh` test skips because `origins/out-*` artifacts are absent). The 10 repo-owned ABIs in `abis.ts` match the current `out/` artifacts.

What holds up well: the relay refuses wrong chains, pre-EIP-155 legacy transactions, contract creation, value on non-payable functions, empty calldata, truncated calldata, unknown selectors, oversize input and malformed RLP (all confirmed by probe). Sender recovery uses viem's `recoverTransactionAddress` and the hash is `keccak256(raw)`, which is correct for every type. Rules key on (chain, address), so the three addresses that are reused across chains (see S-20) cannot be confused. Every `prepare*` encodes arguments in the ABI's order (checked against input names, including the three same-typed address arguments of `initiateSagaWithCovenant` and `authorizeSettlement`). The `getSaga` tuple indexes match the ABI outputs. `previewClearing` follows `ClearingMath.clear`'s tie-breaking exactly. `monitorAll` ranks `unknown` above `warning` and turns any thrown read into `unknown`.

---

## Summary

| ID | Severity | Area | Title |
|---|---|---|---|
| S-01 | High | diagnose | Breaker receivers and the clearing vault are never checked for callback-proxy debt, so diagnoses can say "healthy" while freezes or settlements cannot land |
| S-02 | Medium | relay | EIP-7702 transactions with arbitrary `authorizationList` entries pass the allowlist |
| S-03 | Medium | log walking | `findWracklined` reports `complete: true` and a false `scannedFromBlock` when it stops at its 400-window cap |
| S-04 | Medium | diagnose | Unread or unchecked components are reported as healthy |
| S-05 | Medium | DoS | Loops bounded only by on-chain counters (`originCount`, `destinationCount`) on caller-supplied addresses |
| S-06 | Medium | evidence | `verifyRun` labels a run "REAL ORIGIN" on the caller's word; any emitter of a watched topic is accepted |
| S-07 | Medium | DX / signing | `PreparedTx.chain` collides with viem's `chain` parameter; the documented sign flow throws |
| S-08 | Low | relay | EIP-4844 blob transactions pass the allowlist |
| S-09 | Low | relay | Non-canonical calldata (trailing bytes, dirty high bits) passes |
| S-10 | Low | simulate | `simulateTransaction` does not apply the same checks as `inspectSignedTransaction` |
| S-11 | Low | reads | RPC errors are reported as "not-found" (`getTransactionStatus`) or "NONE" (the settlement-origin slice's `getAuthorization`) |
| S-12 | Low | clearing | `previewClearing` treats differently-cased addresses as different parties and ignores `MAX_PARTICIPANTS` |
| S-13 | Low | input handling | Non-string input throws a `TypeError` in `inspectSignedTransaction`; `NaN`/`Infinity`/negative look-backs are not validated |
| S-14 | Low | errors | `decodeRevert` cannot decode ClearingEngine, BreakerWatch or ERC-20 custom errors |
| S-15 | Low | descriptions | Some `PreparedTx.description`s leave out the value sent or who receives funds |
| S-16 | Info | relay | High-s (malleated) signatures pass inspection; the node rejects them later |
| S-17 | Info | relay | `compileRules` silently takes the first overload, and `rules.find` silently takes the first duplicate rule |
| S-18 | Info | config | Exported config objects (`CHAINS`, `CHAIN_BY_ID`, `DEPLOYMENTS`) are mutable at runtime and feed the relay policy |
| S-19 | Info | evidence | `verifyRun` uses the first origin log only, and its CallbackRequest check matches any 4-topic system-contract log |
| S-20 | Info | deployments | Three addresses are different contracts on different chains |
| S-21 | Medium | packaging | ESM-only exports map: `require()` fails at runtime while TypeScript resolves types for CJS |
| S-22 | Medium | packaging | `viem` is a regular dependency, not a peer, though viem types are part of the public API |
| S-23 | Medium | packaging | No `sideEffects: false`, and ABIs load eagerly: one tiny import bundles 123 KB instead of 17.5 KB |
| S-24 | Medium | packaging | No package README, no LICENSE file, no repository/engines/keywords metadata |
| S-25 | Medium | packaging | `npm publish` ships whatever is in `dist` (no `prepublishOnly`, no clean) |
| S-26 | Medium | DX | Infrastructure addresses and chains are hard-coded inside functions, so own deployments are only partly supported |
| S-27 | Low | packaging | Shipped source maps point to `../src/*.ts`, which is not shipped; no declaration maps |
| S-28 | Low | DX | About 85 of 137 exports have no TSDoc |
| S-29 | Low | DX | Error model: one error class, no codes; bigint results are not JSON-serializable |
| S-30 | Low | API surface | Accidental re-exports and inconsistent naming and shapes raise breaking-change risk |
| S-31 | Low | tests | Gaps in tests for the issues above |
| S-32 | Info | packaging | Versioning: no CHANGELOG; deployment data inside the package makes every redeploy a release; the viem `^2.21.0` floor is untested |

---

## Security and correctness

### S-01 High: callback-proxy debt not checked for breaker receivers and the settlement vault

- **Where:** `src/breaker.ts:186-197` (`diagnoseBreaker` receiver loop), `src/breaker.ts:75-86` (`getReceiverState`), `src/clearing.ts:203-218` (`diagnoseClearing`).
- **What's wrong:** `BreakerReceiver` and `SettlementVault` both extend `AbstractCallback`, the same base as `WracklineGate` (`src/breaker/BreakerReceiver.sol:24`, `src/clearing/SettlementVault.sol:21`). They pay the Base Sepolia callback proxy for every callback. `diagnoseWatch` checks the gate's proxy debt and funding (`gate-in-debt`, `gate-unfunded`). `diagnoseBreaker` and `diagnoseClearing` check only the Lasna side and the bindings, never `callbackProxy.debt(receiver)` / `debt(vault)` or their ETH and reserves.
- **Impact:** A receiver in debt at the proxy gets no freeze callbacks, and nothing reports an error. `diagnoseBreaker` still returns `healthy: true`, and `monitorAll` shows the breaker tile as `ok`. This is the silent failure the board exists to catch, so the board misses it for two of its three slices. Live reads today show debt 0 for all three contracts (`live-reads.mjs`), so nothing is failing now, but nothing would detect it.
- **Fix:** Add `proxyDebt`, `proxyReserves` and `ethBalance` to `ReceiverState` and to the clearing diagnosis (the same reads `getGateState` does). Emit `receiver-in-debt` / `vault-in-debt` as critical, and `receiver-unfunded` / `vault-unfunded` as warning when ETH plus reserves is 0. If those reads fail, emit a warning-level `unverified` finding (see S-04). Add offline tests mirroring `diagnose.test.ts:141`.

### S-02 Medium: EIP-7702 authorization lists pass the relay

- **Where:** `src/relay.ts:101-151` (`inspectSignedTransaction` never looks at `tx.type` or `tx.authorizationList`).
- **What's wrong:** A type-4 transaction to an allowed contract and function is accepted with any `authorizationList`, including authorizations signed by third parties and `chainId: 0` (valid on any chain) authorizations. Probe output:
  `eip7702 authorizationList (third-party authority) → ok: true`, `eip7702 chainId-0 (any chain) authorization → ok: true`.
- **Impact:** The relay's stated property is that its allowlist "is the whole of what can be written" (relay.ts:41, DEVELOPERS.md). A 7702 transaction also writes delegation code onto every authority's account, pointing at arbitrary contracts. That turns the relay (and `POST /v1/transactions/send` and the MCP write tool) into a broadcaster for arbitrary account delegations, which is an open-proxy shape. Each authority did sign its authorization, so this does not steal funds directly. Sepolia and Base Sepolia both accept type-4 transactions.
- **Fix:** Allow only `type ∈ {legacy (EIP-155), eip2930, eip1559}`. Reject `eip4844` and `eip7702` explicitly with a reason, and reject any non-empty `authorizationList` or `blobVersionedHashes` defensively. Add tests for both.

### S-03 Medium: `findWracklined` reports a truncated scan as complete

- **Where:** `src/evidence.ts:218` (`windows < 400`), `src/evidence.ts:233` (`complete: to < floor || out.length < limit`, `scannedFromBlock: floor`).
- **What's wrong:** When the loop stops at the 400-window cap, `to` is still above `floor` and fewer than `limit` receipts were found, so `complete` comes out `true`. `scannedFromBlock` reports the requested floor, not the block where the scan stopped. Probe: a 24 h look-back on a stub chain made 400 calls, scanned 80,000 blocks, and returned `complete: true, scannedFromBlock: 9568000` while the real stop was 9,920,000. The opposite error also happens: when the limit is reached in the last window, `complete` is `false` though everything was scanned.
- **Impact:** 400 windows × 200 blocks covers about 4.4 h on Base Sepolia. The MCP tool allows `lookbackSeconds` up to 86,400 (`packages/mcp/src/tools.ts:115`). A caller who asks "was this commitment released in the last day?" can get "no receipts, complete" when the receipt is 5 to 24 h old. They could then reclaim, chase a payout that already happened, or report a failure that did not occur.
- **Fix:** Track the lowest block actually queried. Return `scannedFromBlock: lowestQueried` and `complete = reachedFloor && (out.length < limit || reachedFloorInLastWindow)`. Add a `truncated: "window-cap" | "limit" | null` field. Either reject requests whose range exceeds the cap, or make the cap an option. `getEpochObligations` computes `complete` correctly (it compares counts) but can issue 2,000 sequential `eth_getLogs` calls (probe: 30-day look-back made 2,000 calls). Document that, or lower it when `fromBlock` is not given.

### S-04 Medium: unknown or unchecked state reported as healthy

The stated invariant is that `unknown` must never be reported healthy. These paths break it:

- `src/wrackline.ts:104-111`: `getGateState` turns a failed `debt`/`reserves` read into `null`. `diagnoseWatch` (`wrackline.ts:259`) then skips `gate-in-debt` without a finding. If the RPC fails only on that read, the pair is `healthy: true` with the gate's debt unknown.
- `src/wrackline.ts:199`: with no `gate` argument, `diagnoseWatch` never inspects the gate the watch is bound to (`w.gate`). The MCP tool passes no gate whenever the caller supplies a watch (`packages/mcp/src/tools.ts:53`). An indebted bound gate is then reported healthy.
- `src/breaker.ts:187-189`: a destination on any chain other than Base Sepolia is an `info` finding (`destination-not-checked`), so `healthy` stays `true` with a receiver never read.
- `src/wrackline.ts:236`: a paused watch is `info`, so `healthy: true` while "it receives nothing until resumed". This is a deliberate choice that is tested (`diagnose.test.ts:111`), but for a monitoring board a paused live watch means no payouts.
- A watch with `originCount == 0` (subscribed to nothing) gets only the `no-events-yet` info finding.
- **Impact:** Dashboards and agents read `healthy` and `severity`. These cases show green for states that are unknown or non-functional.
- **Fix:** Add a finding severity (or a separate `verified: boolean`) for "could not check". Make it at least `warning`, so `healthy` is false, and map it to `unknown` in `monitorAll`. In `diagnoseWatch`, when `gate` is omitted and `w.gate` is non-zero, diagnose `w.gate`. Make `destination-not-checked` a warning. Consider `watch-paused` and `no-origins` as warnings, or document clearly that `healthy` means "configured as intended", not "will deliver".

### S-05 Medium: unbounded loops driven by on-chain counters

- **Where:** `src/wrackline.ts:166` (`for i < originCount`, one sequential `originAt` read each), `src/breaker.ts:117` (`for i < destinationCount`), then `breaker.ts:186-197` (six reads per destination).
- **What's wrong:** The loop bound comes from the contract at a caller-supplied address. A contract on Lasna that returns `originCount = 2**64` makes `getWatchState` loop until the process dies. The API exposes this as `GET /v1/watch/diagnose?watch=…` and MCP as `wrackline_diagnose_watch` / `wrackline_diagnose_breaker` with a free `watch` address.
- **Impact:** One cheap request ties up the server's event loop and burns the operator's RPC quota (amplification). The web app is affected only for the user's own tab.
- **Fix:** Cap both counts (for example 32), read them in parallel or with multicall, and return a `truncated` flag plus a warning finding when the cap is hit.

### S-06 Medium: `verifyRun` origin label is caller-asserted

- **Where:** `src/evidence.ts:68` (any log whose topic0 is a watched topic, from any address), `src/evidence.ts:172` (`origin: a.mock ? "MOCK ORIGIN" : "REAL ORIGIN"`).
- **What's wrong:** The doc comment says "Nothing you pass in is trusted", but the REAL/MOCK label is exactly what the caller passes. `src/harness/WracklineEmitter.sol` emits the identical `SettlementExecuted` topic, so a mock run verifies as `verified: true, origin: "REAL ORIGIN"` if `mock` is omitted. The origin emitter is also never checked against the watch's configured origins (`originAt`).
- **Impact:** Evidence output can overstate an integration. The project's own LIMITS and the mock emitter's NOTICE exist to prevent exactly that.
- **Fix:** Derive the label from `hit.address`. Report REAL only if the address is a known origin (the settlement adapter in `DEPLOYMENTS.live.sepolia`, the saga vault in `DEPLOYMENTS.live.baseSepolia`) or one of the watch's configured `(chainId, emitter, topic0)` origins. Otherwise add a `FAIL`/`UNVERIFIED` row "origin emitter is not a configured origin of this watch". Keep `mock` only as an extra assertion that must agree.

### S-07 Medium (DX, fails closed): `PreparedTx.chain` vs viem's `chain`

- **Where:** `src/types.ts:9` (`chain: ChainKey`), `docs/DEVELOPERS.md` §"Simulate, sign, send" (`myWallet.signTransaction({ ...tx, nonce: sim.nonce })`).
- **What's wrong:** viem's wallet actions treat `chain` as a `Chain` object. Spreading a `PreparedTx` passes the string `"baseSepolia"`. Probe: `ChainMismatchError: The current chain of the wallet (id: 84532) does not match the target chain for the transaction (id: undefined – undefined)`. With `chain`, `description` and `requires` removed, the same transaction signs and the relay accepts it.
- **Impact:** The primary documented write flow does not work with viem wallet clients. Users then build transactions by hand, which is where wrong-chain and wrong-field mistakes come from. It fails closed, so the risk is DX, not funds.
- **Fix:** Rename the field to `chainKey` (breaking, do it before 1.0), or add `toViemRequest(tx): { chainId, to, data, value }` / `tx.request`, and update the docs example to use it. Add a test that signs a `PreparedTx` with a viem wallet client and passes it to `inspectSignedTransaction`.

### S-08 Low: blob transactions pass

- **Where:** `src/relay.ts:101-151`.
- **What's wrong:** Probe: `eip4844 blob hashes, no sidecar → ok: true`. A sidecar-wrapped form exceeds the 8 KiB limit, and Base Sepolia does not accept blob transactions, so in practice the node rejects them.
- **Impact:** None on funds. It is a policy gap, and the reason text a caller gets comes from the node instead of the relay.
- **Fix:** Covered by the type allowlist in S-02.

### S-09 Low: non-canonical calldata passes

- **Where:** `src/relay.ts:143-146`.
- **What's wrong:** `decodeFunctionData` ignores trailing bytes and reads only the low 20 bytes of an address word. Probe: `reclaim(...)` followed by 2,000 junk bytes gives `ok: true`, and `claim(address)` with dirty high bits gives `ok: true`. Solidity ignores extra calldata, so the call runs as decoded. Dirty bits make solc's decoder revert.
- **Impact:** The decoded function cannot change, so this does not bypass the allowlist. It does let the relay carry up to about 8 KB of arbitrary payload per transaction, and the "calldata does not decode" claim in DEVELOPERS.md is weaker than stated.
- **Fix:** After decoding, re-encode with `encodeFunctionData({ abi, functionName, args })` and require the result to equal `tx.data` (case-insensitive). Put the decoded `args` in `RelayInspection` so a UI can show them.

### S-10 Low: simulate/send policy parity

- **Where:** `src/relay.ts:267-292`.
- **What's wrong:** `simulateTransaction` checks contract, selector and payability, but not that the calldata decodes. Probe: truncated calldata gives `allowed: true` where inspection says "does not decode". A negative `value` passes the `> 0n` check. Simulation cannot see a transaction type, so S-02 and S-08 are not mirrored either.
- **Impact:** "Allowed" in simulation can differ from what send will accept.
- **Fix:** Extract one `checkCall(rule, data, value)` used by both paths (decode plus canonical re-encode, `value >= 0n`), and test simulate and inspect against the same fixtures.

### S-11 Low: RPC errors conflated with absence

- **Where:** `src/relay.ts:163-177` (`getTransactionStatus`: any error, including timeout or 429, becomes `not-found`), the settlement-origin slice, lines 46-52 (`getAuthorization`: any error becomes `status: "NONE"`).
- **Impact:** After `sendSignedTransaction`, a flaky RPC reports `not-found`. A user may then re-sign the same action with a new nonce and execute it twice (for example two deposits). An RPC outage reads as "authorization does not exist".
- **Fix:** Catch only viem's `TransactionReceiptNotFoundError` / `TransactionNotFoundError`. Decode `UnknownAuthorization` specifically and rethrow anything else, or add an `"unknown"` status.

### S-12 Low: `previewClearing` address normalization and participant cap

- **Where:** `src/clearing.ts:39-46, 48-72`.
- **What's wrong:** The positions are a `Map` keyed by the address string. Probe: `A→B 10` plus `b→A 10` (where `b` is `B` lower-cased) gives three parties and one payment of 10, while the true net is zero. Solidity compares addresses as values. The engine's `MAX_PARTICIPANTS` / `TooManyParticipants` revert is not modelled, so the preview can show a result for an epoch the engine cannot clear.
- **Fix:** Normalize with `getAddress()` on input. Accept an optional `maxParticipants` and return `{ ok: false, reason: "TooManyParticipants" }`.

### S-13 Low: input validation

- `src/relay.ts:104` computes `keccak256(raw)` before validating `raw`. Non-string input throws `TypeError: raw.startsWith is not a function` instead of returning reasons (probe).
- `src/evidence.ts:212` and `src/clearing.ts:104`: `lookbackSeconds` of `NaN` or `Infinity` throws a bare `RangeError` from `BigInt()`. A negative value silently scans nothing and returns `complete: true` (probe).
- **Fix:** Check `typeof raw === "string"` first and hash only after validation. Validate `lookbackSeconds` as a finite non-negative number, and `limit` as a positive integer.

### S-14 Low: revert decoding coverage

- **Where:** `src/relay.ts:229`.
- **What's wrong:** The merged error ABI omits `clearingEngineAbi` and `breakerWatchAbi` (both allowlisted for `coverDebt`; errors include `InsufficientFunds`, `NotAuthorized`, `TransferFailed`) and the OpenZeppelin ERC-20 errors in the settlement origin's mock-token ABI (`ERC20InsufficientAllowance`, …). Those reverts come back as "unrecognised data". There are no selector collisions among the included errors (`abi-check.mjs`).
- **Fix:** Build `errorAbi` from every ABI, and add the standard OZ ERC-20 errors.

### S-15 Low: descriptions that omit what is being signed

- `prepareDepositToWatch` / `prepareDepositToGate` (`src/wrackline.ts:345, 355`): the description does not state the value sent.
- the saga-origin slice's `prepareInitiateSaga` (line 68): the description does not name `settlementRecipient`, `forwardRecipient` or `feeRecipient`, who later receive the escrowed funds.
- The approve steps (`wrackline.ts:298`, `breaker.ts:241`, `clearing.ts:241`) name neither the token address nor the spender address.
- Amounts are raw base units with no decimals, which is acceptable if stated.
- **Impact:** Users are told to read `description` before signing, so it should state every value-moving parameter.
- **Fix:** Interpolate value (in wei and in ether/REACT), recipients, token and spender into the descriptions. Add a test asserting that every address and amount argument appears in the description.

### S-16 Info: high-s signatures pass inspection

`relay-probe.mjs` "high-s signature (malleated)" gives `ok: true`. Nodes reject these under EIP-2, so the user gets "broadcast failed" instead of a policy reason. Optional fix: reject `s > n/2`.

### S-17 Info: rule compilation ambiguity

`src/relay.ts:74`: `getAbiItem({ name })` returns the first overload when a name is overloaded, so only one overload is allowed. That fails closed, but silently. No ABI here has overloads today. `src/relay.ts:130`: `rules.find` takes the first rule for a (chain, address), so an operator's extra rule for an already-listed contract is silently ignored. Fix: throw on overloaded names unless a full signature is given, and merge or reject duplicate (chain, address) rules.

### S-18 Info: mutable config feeds policy

`CHAINS`, `CHAIN_BY_ID` (`src/chains.ts:27, 56`) and `DEPLOYMENTS` (`src/deployments.ts:9`, `as const` is type-only) can be mutated at runtime. `defaultRelayRules()` and `inspectSignedTransaction` read them on every call, so any code in the same process or page can change the relay policy. Fix: `Object.freeze` (deep) them.

### S-19 Info: `verifyRun` matching is loose

`src/evidence.ts:68` uses the first matching origin log only. A transaction with two origin events can FAIL the eventId check for the second one. `src/evidence.ts:86` counts any 4-topic log from the system contract as a `CallbackRequest`, without checking topic0 or that the request targets the gate. Fix: match the log whose recomputed `eventId` equals the receipt's, and check the `CallbackRequest` topic0 and its chain/contract topics.

### S-20 Info: one address, different contracts on different chains

`0x798f07d2…a271` is the saga origin's test USDC on Base Sepolia and the live watch on Lasna. `0xab242cDf…5D92` is the live gate on Base Sepolia and the failure-demo watch on Lasna. The relay keys on (chain, address) and EIP-155 binds signatures to a chain, so nothing in the SDK is affected. A user pasting an address into an explorer or wallet on the wrong chain can be misled. Fix: note it in `DEPLOYMENTS` docs and the package README.

---

## npm readiness and developer experience

### S-21 Medium: exports map is ESM-only and the types condition masks it

- **Where:** `packages/sdk/package.json` `exports: { ".": { "types", "import" } }`.
- **What's wrong:** There is no `default` or `require` condition and no `./package.json` subpath. In the consumer test, `require("@wrackline/sdk")` fails with `ERR_PACKAGE_PATH_NOT_EXPORTED`, even on Node 22, which supports `require(esm)`. TypeScript resolves the types for a CJS file (`cjs.cts`, `module: nodenext`) without error because `types` matches first, so CJS users get no compile error and a runtime crash. `import("@wrackline/sdk/package.json")` also fails, and some tools need that path.
- **Fix:** `"exports": { ".": { "types": "./dist/index.d.ts", "import": "./dist/index.js", "default": "./dist/index.js" }, "./package.json": "./package.json" }`. That makes `require(esm)` work on Node ≥ 20.19 / 22.12. Alternatively, build a CJS copy with tsup and use split `import`/`require` types. Run `@arethetypeswrong/cli` in CI (it was not available offline here).

### S-22 Medium: viem should be a peer dependency

- **Where:** `package.json` `"dependencies": { "viem": "^2.21.0" }`.
- **What's wrong:** The public API takes and returns viem types: `Clients = Record<ChainKey, PublicClient>`, `LocalAccount` in the settlement-origin slice's `signAuthorization`, `Abi` in `RelayRule`. A consumer on a different viem minor gets a second viem copy. That costs bundle size, and `PublicClient` / `LocalAccount` from their copy can fail to type-check against the SDK's copy.
- **Fix:** Move viem to `peerDependencies: { "viem": "^2.21.0" }` plus `devDependencies`. Test the declared floor (S-32).

### S-23 Medium: tree-shaking and bundle size

- **Where:** `package.json` (no `sideEffects`), `src/abis.ts` (14 ABIs, 177 KB unminified, includes `internalType` fields), plus top-level work in `relay.ts:229` (`errorAbi` built at import), `deployments.ts` (about 30 `getAddress` checksums at import) and `events.ts` (keccak at import).
- **Measured (esbuild, minified, browser):** `import { commitmentIdOf }` alone bundles **123,361 bytes**, of which 56 KB is `abis.js`. The same import with `sideEffects: false` added to the package copy is **17,565 bytes**, against a viem-only baseline of 17,421. `abis.js` gzips to about 8 KB.
- **Fix:** Add `"sideEffects": false`. Make `errorAbi` lazy (compute on first `decodeRevert`). Strip `internalType` in `gen-abis.mjs`. Consider an `./abis` subpath export instead of `export * as abis` from the root.

### S-24 Medium: missing package README, LICENSE and metadata

- `packages/sdk` has no `README.md`, so the npm page would be blank. The SDK docs live in `docs/DEVELOPERS.md` and assume a monorepo checkout ("npm install from the repo root").
- There is no `LICENSE` file in the package or the repo root, although `"license": "MIT"` is declared. MIT requires the notice to ship.
- `repository` (with `directory: "packages/sdk"`), `homepage`, `bugs`, `keywords`, `author` and `engines` (`"node": ">=20"`) are missing.
- **Fix:** Add a package README covering install, a 10-line quick start, the testnet/unaudited warning and LIMITS, how to use your own deployment (S-26) and a link to DEVELOPERS.md. Add a LICENSE file and list it in `files` (npm includes LICENSE automatically if it exists in the package directory). Fill in the metadata.

### S-25 Medium: publish can ship a stale or wrong `dist`

- **Where:** `package.json` scripts (`build` only).
- **What's wrong:** There is no `prepublishOnly`/`prepack` build, no clean step (tsc leaves outputs of deleted modules in `dist`), and no test gate. `npm pack --dry-run` packs 55 files from whatever `dist` currently holds.
- **Fix:** `"clean": "rm -rf dist"`, `"prepack": "npm run clean && npm run build"`, and `"prepublishOnly": "npm test"` (from the root, or a package-local test script). Publish from CI with `npm publish --provenance --access public`.

### S-26 Medium: hard-coded deployments limit "bring your own deployment"

- **Infrastructure fixed inside functions:** `getGateState` (`wrackline.ts:96`) and `diagnoseWatch` (`wrackline.ts:256`) use `DEPLOYMENTS.infrastructure.callbackProxy.baseSepolia`. `getReactiveHealth` and `getWatchState` use the system contract. `diagnoseBreaker` uses the Base proxy.
- **Chain fixed per function:** gates, receivers, ledgers and vaults are always read on `clients.baseSepolia`, watches always on `clients.lasna`. `ChainKey` is a closed union of three testnets, so Reactive Mainnet (1597) and any other destination chain are impossible. `monitorAll` takes no deployment argument.
- **What works:** most readers and `prepare*` functions take addresses; RPCs can be overridden (`createClients({ rpc })`, `WRACKLINE_RPC_*`); `compileRules(customRules)` supports a custom relay policy. None of this is documented as a supported path.
- **Fix:** Accept an optional `deployment`/`infrastructure` object (defaulting to `DEPLOYMENTS`) in the diagnose functions and `monitorAll`. Let `createClients` take a custom viem `Transport` or EIP-1193 provider. Document "pointing the SDK at your own contracts" in the README. Plan a `ChainKey`/`CHAINS` extension point before 1.0.

### S-27 Low: source maps and declaration maps

`files: ["dist"]` ships `*.js.map` whose `sources` point to `../src/*.ts`, which is not shipped, so debuggers show missing sources. There is no `declarationMap`, so "go to definition" lands in `.d.ts`. Fix: ship `src` and enable `declarationMap`, or set `inlineSources: true`, or drop the maps.

### S-28 Low: TSDoc coverage

A heuristic scan (an export not preceded by a `/** */` block) finds about 85 of 137 exports undocumented. Examples: `getScopeState`, `getReceiverState`, `getGuardedVault`, `isGuardian`, `compileRules`, `getTransactionStatus`, `decodeRevert`, `getSaga`, `getLedgerState`, `getEngineState`, `getCommitmentById`, `getGateState`, `getWatchState`, `prepareReclaim`, `prepareClaim`, `prepareCoverDebt`, `CHAINS`, `chainKeyForId`, `Finding`, `Severity`, `RelayInspection`, `Simulation`. Units (wei, base units, seconds) are well documented where comments exist. Fix: document every export, and gate it with `eslint-plugin-jsdoc` or a TypeDoc `validation.notDocumented` run.

### S-29 Low: error model and serialization

Only `RelayRejected` is a typed error. Everything else throws `Error` with a prose message (`chainKeyForId`, the `sendSignedTransaction` "broadcast failed"/"node returned hash"/"Another transaction probably used this nonce" errors) or lets raw viem errors through. Consumers have to regex messages. Results are full of `bigint`, so `JSON.stringify` throws on them. Fix: define `WracklineError` with a `code` (`UNSUPPORTED_CHAIN`, `BROADCAST_FAILED`, `NONCE_CONFLICT`, `HASH_MISMATCH`, …) and a `cause`, and export a `toJSONSafe()` / replacer helper (the API package presumably has one already).

### S-30 Low: public API surface and naming

- Accidental re-exports: `toFunctionSelector` (viem's function, `evidence.ts:178`), `PublicClient` (`wrackline.ts:369`), `systemContractAbi` exported from two modules, `ChainKey` re-exported from `evidence.ts`. Each becomes API that cannot be removed without a breaking change.
- Inconsistent structure: the wrackline slice is flat at the root (`diagnoseWatch`, `prepareCommit`) while the other slices are namespaces (`breaker.diagnoseBreaker`). Argument order varies (`prepareCoverDebt(chain, contract)` against `(address, …)` elsewhere). `getCommitment` takes an object where its siblings are positional. `Diagnosis.limits` is `readonly {id,text}[]` while the other diagnoses use `typeof LIMITS`. The `RANK`/`worst` helpers are duplicated four times.
- `export * as abis` exposes every generated ABI (including the origins' mocks) as public API, so a contract change becomes a type-level breaking change.
- **Fix:** Settle the shape before publishing 0.x widely: either everything namespaced or everything flat with slice prefixes, one `Diagnosis<T>` type, and no re-exports of third-party functions. Use `api-extractor` to lock the surface.

### S-31 Low: test coverage gaps

No tests cover: 7702/blob/access-list/high-s/trailing-calldata in the relay; `diagnoseBreaker` and `diagnoseClearing` offline (only `fundingFindings` and `monitorAll`'s unknown path are covered); the `findWracklined`/`getEpochObligations` window math and `complete` flag; RPC-error paths in `getTransactionStatus` and `getAuthorization`; signing a `PreparedTx` with a viem wallet; browser execution of `createClients` (no `process`); and the packed package itself (exports, types, CJS). `abis-fresh.test.ts` skips silently when artifacts are missing, which is the normal offline state, so ABI drift is not caught in a default `npm test`.

### S-32 Info: versioning and dependency floor

There is no CHANGELOG and no release process. `DEPLOYMENTS` (with `recordedAt`) is compiled into the package, so every redeploy is a release, and changing an address is arguably a breaking change. The `viem ^2.21.0` floor is untested: only 2.58.8 is installed, and older 2.x `parseTransaction` may handle type-4 differently. The `@wrackline` npm scope is unclaimed (`npm view @wrackline/sdk` returns 404), so the org must be created before the first publish. Separately, `@wrackline/mcp` depends on `"@wrackline/sdk": "*"`, which is unsafe once published. Fix: add Changesets or a hand-kept CHANGELOG, state the semver policy for deployment data (or move it to a separate `@wrackline/deployments` package or JSON), add a CI job on the viem floor, and pin `@wrackline/sdk` to `^0.1.0` in dependents.

---

## npm publish checklist

| Item | Status | What to do |
|---|---|---|
| Package name and scope | Missing (scope) | `@wrackline/sdk` is free on npm (404), but the `wrackline` org or user must exist and own it; publish with `--access public` |
| Version | Done (0.1.0) | Keep 0.x until S-07, S-26 and S-30 are settled |
| `exports` with types | Partial | `types` + `import` present; add `default` and `./package.json` (S-21) |
| CJS support | Missing | Decide ESM-only (document it, add `default` for `require(esm)`) or dual build (S-21) |
| `main`/`types` fallback | Done | `main: dist/index.js`, `types: dist/index.d.ts` |
| `files` | Partial | `["dist"]`; add `README.md`, `LICENSE`, and `src` if source maps stay (S-27) |
| `sideEffects: false` | Missing | Add it; measured 123 KB → 17.5 KB for a small import (S-23) |
| `engines` | Missing | `"node": ">=20"` (matches root and docs) |
| `license` field and LICENSE file | Partial | Field says MIT, but no LICENSE file exists anywhere; add one (S-24) |
| `repository` / `homepage` / `bugs` | Missing | Add, with `repository.directory: "packages/sdk"` |
| `keywords`, `author` | Missing | Add (reactive-network, viem, cross-chain, circuit-breaker, testnet) |
| viem as peer dependency | Missing | Move to `peerDependencies` + `devDependencies` (S-22) |
| Dependency floor tested | Missing | CI job with `viem@2.21.0` (S-32) |
| Type declarations | Done | `.d.ts` emitted, strict, consumer type-check passes under `nodenext`, `bundler` and `node10` |
| Declaration maps | Missing | `declarationMap: true` (S-27) |
| Source maps resolvable | Missing | Ship `src` or inline sources (S-27) |
| Package README | Missing | Write `packages/sdk/README.md` (S-24) |
| TSDoc on every export | Missing (~38% covered) | S-28 |
| Examples | Partial | Good snippets in DEVELOPERS.md, but the write-flow example is broken (S-07); add a runnable `examples/` folder |
| Typed errors | Partial | `RelayRejected` only (S-29) |
| CHANGELOG / release process | Missing | Changesets or a CHANGELOG (S-32) |
| Build on publish, clean dist | Missing | `prepack: clean && build`, `prepublishOnly: test` (S-25) |
| Provenance | Missing | `npm publish --provenance` from CI |
| `npm pack --dry-run` contents | Done | 55 files, 75.0 kB packed / 680.2 kB unpacked; no secrets, no tests, no `.env` |
| ABI freshness gate | Partial | Script exists; the test skips when `origins/out-*` is absent (S-31) |
| Testnet/unaudited warning | Done | In `description`, `LIMITS`, and docs; repeat it at the top of the package README |
| Own-deployment support documented | Missing | S-26 |
| Security fixes before publish | Missing | At minimum S-01, S-02, S-03, S-05 (the relay and the API/MCP surfaces depend on the SDK's behaviour) |
| Dependents pin the SDK | Missing | `@wrackline/mcp` uses `"*"`; pin `^0.1.0` |
