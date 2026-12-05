# Wrackline internal audit (2026-12-04)

**This is an internal review, not an independent audit.** It was run by the same AI agent that wrote the code: five
review passes (contracts, SDK, MCP/API, web app and scripts, landing page and design system), fix passes, and a second,
adversarial review of the contract fixes. Treat it as a pre-audit. Wrackline is testnet-only, holds no keys, and signs
nothing server-side. One operator controls every contract.

The full reports are in [`docs/audit/`](audit/):
[contracts](audit/contracts.md) · [sdk](audit/sdk.md) · [mcp-api](audit/mcp-api.md) ·
[web-scripts](audit/web-scripts.md) · [frontend](audit/frontend.md) · [contract changes](audit/CONTRACT_CHANGES.md).
The reports describe the code **before** the fixes; this file has the current status. The landing-page fixes are on the
`design-moodboard` branch.

## Summary

| Area | Findings | Fixed | Partly fixed or documented | Open |
|---|---|---|---|---|
| Contracts (`src/`) | C-01 to C-16 | 14 | 2 (C-02 spam residual = R-02; C-09 design limit) | 0 |
| Review of the contract fixes | R-01 to R-05 | 2 (R-01, R-05) | 2 (R-02, R-03 documented) | 0 |
| SDK (`packages/sdk`) | S-01 to S-32 | 31 | 1 (S-23: ABI `internalType` not stripped) | 0 |
| MCP and API (`packages/mcp`, `packages/api`) | A-01 to A-18 | 18 | 0 | 0 |
| Web app (`apps/web`) | W-01 to W-13 | 13 | 0 | 0 |
| Scripts (`script/`, `origins/origins.sh`, CI) | X-01 to X-14 | 13 | 0 | 0 (X-14 was a clean secret scan) |
| Landing page and skill (`docs/moodboard`, `.kiro/skills`) | F-01 to F-35 | 32 | 2 (F-13 inline styles; F-17 first-frame task) | 0 (F-14, F-35 were verified-OK) |
| Native origins (`src/origins/`, 2026-12-05) | O-01 to O-04 | 1 (O-01, redeployed as release stack v2) | 3 (O-02 to O-04 by design, documented) | 0 |

**Every contract was redeployed** after the fixes, and the live runs were repeated on the new contracts: see
[EVIDENCE.md, post-audit deployment](EVIDENCE.md#post-audit-deployment-2026-12-04).

**Since 2026-12-05 the origins are native.** Wrackline's own `SettlementDesk`, `SagaDesk` and `TestUSD`
([ORIGINS.md](ORIGINS.md)) replaced the earlier origin contracts, and every stack was redeployed on them on 2026-12-05.
The SDK's `DEPLOYMENTS` points at those contracts; the earlier sets are in `RETIRED_DEPLOYMENTS` (`postAudit`,
`preAudit`) for the historical evidence only. The origin contracts got their own review on 2026-12-05: [Origins review](#origins-review-2026-12-05).

## How it was checked

- Every in-scope file read by a reviewer; Slither on `src/` (28 results before, triaged; the new results after the fixes
  were all false positives).
- Foundry proof-of-concept tests in `test/audit_poc/` (one per contract finding) now pass **because the attack fails**.
  `test/review/` holds the second review's tests. `test_refuted_*` tests show a suspected bug is absent.
- Probes against the live testnets and a local API/MCP server.
- Headless Chromium with axe-core for the web app and the landing page.
- Live checks on the redeployed contracts: the C-01, C-03 and R-01 attacks were simulated against the chain and revert
  (`AmountTooLarge`, `InsufficientBalance`, `ReleasableByProof`).

Results after the fixes and the redeploy (2026-12-04):

| Check | Result |
|---|---|
| `forge test` | 249 passed, 0 failed, 11 skipped (fork tests that need an RPC) |
| `forge fmt --check` | clean |
| `npx vitest run` (SDK, API, MCP, skill; offline) | 336 passed, 44 skipped (live tests) |
| Live SDK/API/MCP tests (`WRACKLINE_LIVE=1 vitest run --no-file-parallelism`) | 379 passed, 1 failed, 0 skipped; the failure was a public-RPC rate limit, and that test and its file (88 of 88) pass on a re-run |
| `apps/web`: `tsc`, `vitest run` | clean; 76 passed, 4 skipped offline; live 80 of 80 when run per file (two board/net reads hit rate limits when run together) |
| `apps/web` browser smoke test (fake wallet that refuses to sign, axe on every page, CSP) | 17 of 17 pass, 0 axe violations, 0 CSP violations, nothing broadcast |
| `test/scripts/test-deploy-guard.sh` / `test-script-guards.sh` | 87 / 222 passed, 0 failed |
| `script/preflight.sh all` on the new release stack | 22 passed, 0 failed |
| `script/evidence.sh` on the post-audit settlement and saga runs (Runs 1b, 2b) | exit 0, every hop verified, REAL ORIGIN |
| `npm audit` | 0 vulnerabilities (was 7) |
| SDK packaging: publint, attw, `npm pack`, install-and-import smoke test | all pass (ESM and CJS) |
| Landing: axe-core, `check-tokens.mjs`, console, CLS | 0 violations; tokens in sync; no errors; CLS 0.0001 (was 0.0114) |

Re-run on 2026-12-05, after the native-origin redeploy (offline suites only):

| Check | Result |
|---|---|
| `forge test` | 249 passed, 0 failed, 11 skipped (fork tests that need an RPC) |
| `npm test`: root `vitest run` (SDK, API, MCP, skill) | 335 passed, 43 skipped (live tests) |
| `npm test`: `apps/web` `vitest run` | 136 passed, 5 skipped |
| `test/scripts/test-deploy-guard.sh` / `test-script-guards.sh` | 87 / 204 passed, 0 failed |
| `script/evidence.sh` on the 11 native-origin release runs | exit 0 each, REAL ORIGIN ([SUMMARY](evidence/native/SUMMARY.md)) |

## Contracts

| ID | Severity | Issue | Status |
|---|---|---|---|
| C-01 | **Critical** | Unchecked `uint256 -> int256` cast in netting: anyone could forge a debt and take any depositor's balance; amounts of 2^255 or more bricked the epoch | Fixed. Amounts capped at 2^128−1 in the ledger (`AmountTooLarge`), checked cast in `ClearingMath`, out-of-range amounts rejected by the engine without reverting, and the math runs in a try/catch self-call that fails the epoch instead of `react()` |
| C-03 | **High** | A throwaway address with no deposit registered an IOU to a debtor, netting away the debtor's real debt | Fixed. `register` locks the debtor's amount in the vault (reverts `InsufficientBalance` if short); `applyNetting` pays only from locks, so shortfalls cannot happen (`coverShortfall` removed). Shown live in Run Ib |
| C-02 | Medium | Participant cap enforced only inside `react()`; epochs could be filled with spam | Fixed (cap enforced by the ledger at registration). Spam residual is R-02 |
| C-04 | Medium | A redelivered `ObligationRegistered` log was counted twice and the real one dropped | Fixed (stored per `(epoch, seq)`, duplicates ignored) |
| C-05 | Medium | Commitment keys could be squatted, blocking the real sponsor | Fixed. The commitment id includes the sponsor; the callback records a proof and anyone sends `release`. Reclaim is refused once a releasing proof exists (R-01) |
| C-06 | Low | The permissionless mock emitter shared the watch and gate with real origins | Fixed (owner-only emitter; `ORIGIN_MODE=both` removed) |
| C-07 | Low | `uint64` overflow in DetectionWatch's window check | Fixed (uint256 math; windows over 365 days rejected) |
| C-08 | Low | Balance-delta `deposit` without a reentrancy guard | Fixed (`nonReentrant` on deposit and withdraw in both vaults) |
| C-09 | Low | Whoever moves the metric can trip DetectionWatch; the latch then blinds it | Mitigated (owner-only `MetricEmitter`); the trust in the metric and the latch are documented design limits (`BREAKER.md`) |
| C-10 | Low | The previous owner stayed a guardian after `transferOwnership` | Fixed (two-step ownership and guardian handover; accepting revokes the old owner) |
| C-11 | Info | A failed settlement callback could not be retried | Fixed (`unwind` after `SETTLEMENT_TIMEOUT` returns every lock; a late callback is ignored) |
| C-12 | Info | No collateral lock between close and settlement | Fixed by C-03 |
| C-13 | Info | A commitment could not choose between saga outcomes | Fixed (`requiredTopic0`; shown live in Run 2b: `WrongOutcome` for the rolled-back-only commitment) |
| C-14 | Info | Timelock edges (`MIN_RECLAIM_DELAY`, `UNFREEZE_DELAY` accepted 0) | Fixed (600-second floors); the reclaim-versus-release race is documented and narrowed by R-01 |
| C-15 | Info | Docs claimed guarantees the code did not enforce | Fixed (paused watch skips queued logs; docs reworded) |
| C-16 | Info | Token-compatibility and robustness nits | Fixed |

## Independent review of the fixes

A separate review pass over the contract fixes. Its tests are in `test/review/` (`GateReview.t.sol`,
`ClearingReview.t.sol`): a finding test shows the behaviour, a `test_refuted_*` test shows a suspected bug is absent.

| ID | Severity | Issue | Status |
|---|---|---|---|
| R-01 | Medium | With proof and payout in separate transactions, `reclaim` ignored recorded proofs: from `reclaimAfter` the sponsor could take back a commitment whose origin event had been proven, if nobody had released it yet | Fixed. The gate keeps a per-key proof list, and `reclaim` reverts `ReleasableByProof(id, eventId)` while a proof that would release the commitment exists. New views `proofsOfKey(keyId)` and `releasingProofOf(id)`; the SDK's `getReleasingProof`, and `findProof` asks the gate first ([CONTRACT_CHANGES.md](audit/CONTRACT_CHANGES.md#r-01-reclaim-refused-once-a-releasing-proof-exists)) |
| R-02 | Low | Epoch griefing, the residual of C-02: sybils with one token unit each fill the participant cap, so every honest registration in the epoch reverts. Settlement returns every lock, so it costs the attacker nothing, but each epoch bills the engine (reactive transactions) and the vault (a settlement callback); a drained engine leaves closes undelivered, and an unwind then voids honest debts | Open, documented. Mitigation: a member allowlist on the ledger or a large `MIN_AMOUNT`, plus monitoring the engine's and vault's funding (`monitorAll`, `script/preflight.sh clearing`) |
| R-03 | Info | A commitment id is one-shot per (sponsor, key, `requiredTopic0`): after a reclaim or a release, the same sponsor cannot commit to that key with the same outcome filter again (`AlreadyCommitted`) | Documented (`docs/SPEC.md` 4.5) |
| R-05 | Low | The engine accepts `maxParticipants` 2..16 and the ledger 2..8, and nothing on-chain checks they match (different chains). An engine cap below the ledger's fails every larger epoch, voiding its obligations | Fixed operationally: `script/deploy.sh clearing` passes one `MAX_PARTICIPANTS` to the ledger and the engine and reads both back |

## SDK

| ID | Status |
|---|---|
| S-01 to S-10 | Fixed in the first pass (proxy-debt checks, relay type allowlist, honest truncation, unknown-is-not-healthy, loop caps, emitter-derived origin label, `toTransactionRequest`, canonical calldata, shared `checkCall`) |
| S-11 | Fixed: "not found" and "could not read" are different (`READ_FAILED`) |
| S-12 | Fixed: `previewClearing` merges address spellings and takes a participant cap |
| S-13 | Fixed: typed `INVALID_ARGUMENT` / `UNSUPPORTED_CHAIN` before any hashing |
| S-14 | Fixed: `decodeRevert` covers every generated ABI plus common OpenZeppelin errors |
| S-15 | Fixed: every description names amounts, token, spender or recipients, and the target |
| S-16 to S-19 | Fixed (high-s refused, ambiguous rules refused, frozen config, strict `verifyRun` matching) |
| S-20 | Documented (one address, different contracts on different chains) |
| S-21 to S-26 | Fixed: dual ESM/CJS with correct `types` conditions, viem as a peer dependency, `sideEffects: false` and subpath exports, README/LICENSE/CHANGELOG/metadata, `prepublishOnly` builds and tests, `defineDeployment` for your own deployments. **npm release is no longer blocked by packaging** |
| S-23 | Partly: tree-shaking works (a single helper bundles to about 17.6 KB with viem), but the generated ABIs still carry `internalType` |
| S-27 to S-32 | Fixed (declaration maps, TSDoc on all 262 exports with a check, `WracklineError` with codes and `toJSON`, locked export list, new tests, viem 2.21.0 floor verified) |

## MCP and API

| ID | Status |
|---|---|
| A-01, A-03 to A-08, A-10, A-11, A-14, A-16 | Fixed in the first pass |
| A-02 | Fixed: per-client, cost-weighted read budget (heavy routes cost more), 429 with `Retry-After` |
| A-09 | Fixed: exact content type and a Host allowlist (loopback by default) |
| A-12 | Fixed: per-request deadlines and cancellation through to the RPC, Node server timeouts and limits, SIGTERM drain |
| A-13 | Fixed: prepared transactions carry target and spender checks; `targetPolicy: "refuse"` available |
| A-15 | Fixed: `CORS=*` with writes on is refused unless explicitly overridden |
| A-17 | Fixed: `npm audit` reports 0 vulnerabilities (vitest 5, zod 4, viem 2.58, @hono/node-server 2) |
| A-18 | Fixed: one scrubbed JSON log line per request or tool call, never URLs, bodies or raw transactions |

## Web app and scripts

| ID | Status |
|---|---|
| W-01, W-03 to W-07 | Fixed in the first pass (review fingerprint, wallet checks, sent-tx match, retry safety, checksums, human amounts) |
| W-02 | Fixed: async state keyed by its inputs, superseded reads cancelled, forms remount on a stack switch |
| W-08 | Fixed: strict decimal parsing with limits |
| W-09 | Fixed: CSP built from the RPCs in use, no-referrer, frame refusal, CCIP-read off for reads |
| W-10 to W-13 | Fixed (web-only harness rule, accessibility with axe in the smoke test, EIP-6963 wallet discovery, clear lookup error) |
| X-01 | Fixed in the first pass |
| X-02 | Fixed: chain-id checks before signing; the EIP-712 digest is computed locally and must equal the adapter's |
| X-03 | Fixed: the REAL/MOCK label comes from the chain, and every hop is bound to the one before it |
| X-04 to X-11 | Fixed (atomic records with resume, full read-backs, RPC name aliases, password-file rules, timeouts, bash 3.2 portability, strict vendor check, quoting). The redeploy also added retries on read-after-write lag and accepts cast's `true` receipt status |
| X-12 | Fixed by the contracts pass (chain guards and checked narrowing in the Foundry scripts). `Commit.s.sol` now requires `TOKEN` and adds a `RECLAIM_MARGIN`, after a live `ReclaimTooSoon` |
| X-13 | Fixed: actions pinned by SHA, read-only permissions, script tests in CI (`npm ci --ignore-scripts` not yet run in CI) |
| X-14 | Clean |

## Landing page and design system (`design-moodboard` branch)

| ID | Status |
|---|---|
| F-01 to F-11, F-15, F-16, F-19 to F-24, F-27 to F-30, F-32, F-33 | Fixed in the first pass |
| F-12 | Fixed: GSAP, ScrollTrigger, Lenis, a minimal three.js build and the Geist fonts are vendored with licences and hashes; no CDN requests |
| F-13 | Partly: CSP meta tag with `script-src 'self'` and connect-src limited to the two RPCs; styles still allow `'unsafe-inline'` until the `style=""` attributes move to classes. Hosting headers are documented |
| F-17 | Partly: the scene loads lazily and never under reduced motion, Save-Data, `?scene=0` or without WebGL; the first-frame shader compile is 425 ms on a software renderer (budget 200 ms), not yet measured on a GPU |
| F-18 | Fixed: CLS 0.0001 (was 0.0114 measured, 0.066 in the audit) with self-hosted, preloaded Geist and a metric-matched fallback |
| F-25 | Fixed: one polite announcer for board status changes only |
| F-26 | Fixed: `scroll-padding`; verified by tabbing both ways at 1440 and 390 px |
| F-31 | Fixed |
| F-34 | Fixed: `docs/moodboard/shared.js` holds the shared code and every address |
| F-14, F-35 | Verified OK |

The design-system skill is at version 0.5. Decisions A1 to A18 made during the fixes are marked `default` until the
owner approves them.

## Origins review (2026-12-05)

`SettlementDesk`, `SagaDesk` and `TestUSD` were reviewed after the redeploy, with the release loop around them (watch,
gate). Each finding has a test in [`test/review/OriginsReview.t.sol`](../test/review/OriginsReview.t.sol) that shows the
current behaviour.

| Id | Severity | Status | Finding |
|---|---|---|---|
| O-01 | High (for the settlement use) | **Fixed** (release stack v2) | The obligation id bound only the debtor and the label. The desk accepts any token and any creditor other than the debtor, and the watch does not read either. A debtor can settle with a token it deployed, paid to its own second account, and the event releases every payout committed to that obligation. The `minOriginAmount` floor is met in that token's units. The sponsor cannot stop it: once the proof is recorded, reclaim reverts `ReleasableByProof`. Test: `test_O01_debtorReleasesThePayoutWithAWorthlessTokenPaidToItself`. |
| O-02 | Info | By design | A saga's agent alone decides how it ends. A payout committed to `SagaRecovered` trusts the agent's report that the job was recovered, and the saga can hold any token. Commit to a saga only if you trust its agent. |
| O-03 | Info | By design | `TestUSD` has an open mint (10,000 per call, no total cap). It has no value, and every balance in the demo can be minted by anyone. |
| O-04 | Low | By design | After its deadline anyone may roll a saga back, which emits `SagaRolledBack` and releases payouts committed to "rolled back" or to any outcome. The escrow still goes back to the agent. |

**Fix for O-01 (deployed 2026-12-05 as release stack v2).** The obligation id is now
`keccak256(abi.encode(chainid, desk, debtor, creditor, token, label))`, so the event can only come from that debtor
paying that creditor in that token, and `minOriginAmount` is in a known token's units. A new `SettlementDesk`
(`0x2e8D…8376`), release watch (`0x1D78…382d`) and gate (`0x0194…d183`) were deployed; the SagaDesk and TestUSD are
unchanged. The SDK, MCP and API take `creditor` and `token` to derive the id. Test:
`test_O01_aSettlementInAnotherTokenOrToAnotherCreditorDoesNotRelease`. Live: run fake-settlement-f1 settled the same
label in a junk token to another account; the watch delivered it, the gate recorded its proof, and a release with it
reverted `WrongKey`; the real settlement then released the payout. v1 is `RETIRED_DEPLOYMENTS.nativeV1`.

## Still open, before mainnet or a public deployment

1. **An independent audit.** Nothing here replaces one.
2. **R-02:** epoch griefing in clearing (a member allowlist or a large `MIN_AMOUNT`, and funding monitoring).
3. **F-13, F-17:** inline styles under the CSP, and the scene's first-frame cost on real devices.
4. **S-23:** strip `internalType` from the generated ABIs to cut bundle size.
5. The origins are the owner's code run by the same operator: the runs show the pieces work together, not an
   independent third party's settlement.
