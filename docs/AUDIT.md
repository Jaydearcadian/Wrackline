# Wrackline internal audit (2026-12-04)

**This is an internal review, not an independent audit.** It was run by the same AI agent that wrote the code, using five
separate review passes (contracts, SDK, MCP/API, web app and scripts, landing page and design system), followed by fix
passes. Treat it as a pre-audit. Wrackline is testnet-only, holds no keys, and signs nothing server-side. One operator
controls every contract.

The full reports are in [`docs/audit/`](audit/):
[contracts](audit/contracts.md) · [sdk](audit/sdk.md) · [mcp-api](audit/mcp-api.md) ·
[web-scripts](audit/web-scripts.md) · [frontend](audit/frontend.md). The frontend fixes live on the `design-moodboard`
branch, because the landing page and the design-system skill are there.

## Summary

| Area | Findings | Fixed | Partly fixed | Open |
|---|---|---|---|---|
| Contracts (`src/`) | C-01 to C-16 | 0 | 0 | 16 (**1 Critical, 1 High**, 3 Medium) |
| SDK (`packages/sdk`) | S-01 to S-32 | 10 | 0 | 22 (packaging, DX, Low/Info) |
| MCP and API (`packages/mcp`, `packages/api`) | A-01 to A-18 | 11 | 1 | 6 |
| Web app (`apps/web`) | W-01 to W-13 | 6 | 0 | 7 |
| Scripts (`script/`) | X-01 to X-14 | 1 | 0 | 12 (X-14 was a clean secret scan) |
| Landing page and skill (`docs/moodboard`, `.kiro/skills`) | F-01 to F-35 | 25 | 5 | 4 (F-35 is the verified-OK list) |

**The contract findings are not fixed.** Fixing them changes deployed code, which needs a redeploy and a new live run so
the evidence in `EVIDENCE.md` matches the code. That is waiting for the owner's approval. Until then the clearing stack
(Run I) must be treated as a demo: **do not deposit real value in `SettlementVault`.**

## How it was checked

- Every in-scope file read by a reviewer; Slither run on `src/` (28 results, triaged in the contracts report).
- Foundry proof-of-concept tests in `test/audit_poc/` (17 tests). A finding test passes while the bug **is present**; a
  `test_refuted_*` test passes when a suspected bug is absent. When a contract fix lands, the finding tests must be
  inverted.
- Probes against the live testnets and a local API/MCP server for the SDK, API and MCP findings.
- Headless Chromium with axe-core for the landing page, at 1440 and 390 px, with and without WebGL and reduced motion.
- `npm audit` on the workspace.

Results after the fixes (2026-12-04):

| Check | Result |
|---|---|
| `forge test` | 172 passed, 0 failed, 20 skipped (fork tests) |
| `forge fmt --check` | clean |
| `npx vitest run` (SDK, API, MCP; offline) | 223 passed, 43 skipped (live tests) |
| Live SDK/API/MCP tests (`WRACKLINE_LIVE=1 vitest run --no-file-parallelism`) | 265 passed, 1 skipped. With files in parallel, public RPCs can rate-limit (one 429 flake seen) |
| `apps/web`: `tsc`, `vitest run` | clean; 41 passed, 4 skipped offline; 45 passed live |
| `apps/web` browser smoke test (fake wallet that refuses to sign) | 6 of 6 pass, no browser errors, nothing broadcast |
| `test/scripts/test-deploy-guard.sh` | 63 passed, 0 failed (the real-anvil case skips when anvil can't start) |
| Landing: axe-core, `check-tokens.mjs`, console | 0 violations; 38 tokens in sync, no colour literals; no errors |

## Contracts

| ID | Severity | Issue | Status |
|---|---|---|---|
| C-01 | **Critical** | Unchecked `uint256 -> int256` cast in netting (`ClearingMath.sol:53-54`). Anyone can forge a debt and take any vault depositor's balance; amounts of 2^255 or more brick the epoch | Open. Fix: cap amounts at `uint128` in `ObligationLedger.register`, checked cast in `ClearingMath`, reject in the engine without reverting |
| C-03 | **High** | A throwaway address with no deposit registers an IOU to a debtor, netting away the debtor's real debt; the creditor is left with a shortfall | Open. Fix: lock the debtor's funds in the vault at registration |
| C-02 | Medium | Participant cap enforced only inside `react()`, so going over it reverts and the epoch never clears; epochs can be filled with spam | Open. Fix: enforce the cap in the ledger |
| C-04 | Medium | A redelivered `ObligationRegistered` log is counted twice and the real one is dropped | Open. Fix: dedupe by sequence number per epoch |
| C-05 | Medium | Commitment keys can be squatted, permanently blocking the real sponsor (`WracklineGate.sol:186-188`) | Open. Fix: include the sponsor in the commitment id |
| C-06 | Low | The permissionless mock emitter shares the watch and gate with real origins (fuel-drain griefing) | Open |
| C-07 | Low | `uint64` overflow in DetectionWatch's window check makes `react()` revert | Open |
| C-08 | Low | Balance-delta `deposit` has no reentrancy guard; hook tokens get credited twice | Open |
| C-09 | Low | Whoever moves the metric can trip DetectionWatch, and the latch then blinds it | Open (design limit, documented) |
| C-10 | Low | The previous owner stays a guardian after `transferOwnership`; transfer is single-step | Open |
| C-11 | Info | A failed settlement callback can't be retried | Open |
| C-12 | Info | No collateral lock between close and settlement | Open (solved by the C-03 fix) |
| C-13 | Info | A commitment can't choose between Talos outcomes | Open |
| C-14 | Info | Timelock edges (`MIN_RECLAIM_DELAY`, `UNFREEZE_DELAY` accept 0) | Open |
| C-15 | Info | Docs claim guarantees the code doesn't enforce | Open |
| C-16 | Info | Token-compatibility and robustness nits | Open |

Checked and found sound: callback authentication (RVM id and proxy checks), event and commitment id derivation, replay
protection, the gate's release lock, and the unfreeze timelock. `test_refuted_*` tests cover the gate and timelock.

## SDK

| ID | Severity | Issue | Status |
|---|---|---|---|
| S-01 | High | Callback-proxy debt not checked for breaker receivers and the settlement vault | Fixed |
| S-02 | Medium | EIP-7702 authorization lists pass the relay | Fixed (type allowlist) |
| S-03 | Medium | `findWracklined` reports a truncated scan as complete | Fixed (`truncated`, `requestedFromBlock`, `maxWindows`) |
| S-04 | Medium | Unknown or unchecked state reported as healthy | Fixed |
| S-05 | Medium | Unbounded loops driven by on-chain counters | Fixed (`MAX_ENUMERATED = 32`) |
| S-06 | Medium | `verifyRun` origin label is caller-asserted | Fixed (derived from the emitter; otherwise "UNVERIFIED ORIGIN") |
| S-07 | Medium | `PreparedTx.chain` clashes with viem's `chain` | Fixed (`toTransactionRequest`) |
| S-08 | Low | Blob transactions pass the relay | Fixed |
| S-09 | Low | Non-canonical calldata passes | Fixed (decode/re-encode round trip) |
| S-10 | Low | Simulate and send apply different policies | Fixed (shared `checkCall`) |
| S-11 | Low | RPC errors conflated with absence | Open |
| S-12 | Low | `previewClearing` address normalisation and participant cap | Open |
| S-13 | Low | Input validation gaps | Open |
| S-14 | Low | Revert decoding coverage | Open |
| S-15 | Low | Descriptions omit what is being signed | Open |
| S-16 to S-20 | Info | High-s signatures, rule compilation, mutable config, loose `verifyRun` matching, same address on different chains | Open |
| S-21 to S-26 | Medium | Packaging before npm: ESM-only exports, viem as a peer dependency, tree-shaking, README/LICENSE/metadata, stale `dist` on publish, hard-coded deployments | Open. **Blocks the npm release** |
| S-27 to S-32 | Low/Info | Source maps, TSDoc, error model, API naming, test gaps, version floor | Open |

## MCP and API

| ID | Severity | Issue | Status |
|---|---|---|---|
| A-01 | High (public) | Unbounded RPC loop driven by a caller-chosen contract | Fixed (loop cap, shared with S-05) |
| A-02 | High (public) | Reads are unmetered and some fan out heavily | **Open. Blocks a public deployment** |
| A-03 | Medium | `find_receipts` claims completeness it doesn't have | Fixed |
| A-04 | High (public, keyed RPC) | RPC URL, and any key in it, leaks in error output | Fixed (`describeError`, `scrubErrorText`) |
| A-05 | Medium | Prompt injection through revert strings in MCP output | Fixed (labelled `untrusted` field, `packages/mcp/src/untrusted.ts`) |
| A-06 | Medium (public) | Client-controlled `X-Forwarded-For` used as the rate-limit key | Fixed (`WRACKLINE_TRUSTED_HOPS`) |
| A-07 | Medium (public) | Limiter memory unbounded | Fixed (50k keys, IPv6 keyed by /64) |
| A-08 | Medium (public) | Relay broadcasts EIP-7702 and any tx type | Fixed (shared with S-02, S-08) |
| A-09 | Low | Weak content-type check, no Host validation | Partly fixed (exact content type; Host not validated) |
| A-10 | Low | Validation-issue amplification | Fixed (10 issues max) |
| A-11 | Low | Integer inputs unbounded and misclassified | Fixed |
| A-12 | Info/Medium (public) | No deadlines or cancellation; Node server defaults | Open |
| A-13 | Low | `prepare_*` targets not checked against deployments | Open |
| A-14 | Info/Medium (remote) | MCP schema strictness and limits | Fixed (strict schemas) |
| A-15 | Info/Low | `CORS=*` allowed with writes on | Open |
| A-16 | Info | Docs and contract drift | Fixed |
| A-17 | Info/Low | Dependency advisories | Open (see Dependencies) |
| A-18 | Info/Medium (public) | Logging | Open |

## Web app and scripts

| ID | Severity | Issue | Status |
|---|---|---|---|
| W-01 | Medium | Reviewed steps go stale; the confirmation follows the live form | Fixed (review fingerprint; editing forces a re-review) |
| W-02 | Medium | The previous stack's data is shown, and used, after a switch | Open |
| W-03 | Low | Account switch mid-run not detected | Fixed (`assertWalletReady`) |
| W-04 | Low | Chain race; no check that the sent tx matches the reviewed one | Fixed (`sentTxMismatches`) |
| W-05 | Low | Stuck or replaced tx leads to duplicate sends on retry | Fixed |
| W-06 | Low | Address checksum not enforced | Fixed |
| W-07 | Low | Review shows raw base units | Fixed (human amounts) |
| W-08 to W-13 | Info/Low | Amount parsing, CSP/framing/CCIP-read, harness allowlist, accessibility basics, dependencies, a misleading lookup error | Open |
| X-01 | Medium | `deploy.sh` `LOCAL_ANVIL` guard was a string-prefix check | Fixed (strict URL, anvil client version, chain id 31337 or `LOCAL_ANVIL_CHAIN_ID`) |
| X-02 | Medium | `origins.sh` signs without chain checks and blind-signs an RPC-supplied digest | Open |
| X-03 | Medium | `evidence.sh` can label a mock run as a real origin | Open |
| X-04 to X-13 | Low/Info | No resume, narrow read-back, RPC variable naming, secrets handling, timeouts, portability, vacuous vendor check, interpolation, Foundry scripts, CI supply chain | Open |
| X-14 | Info | Git history secret scan | Clean |

## Landing page and design system (`design-moodboard` branch)

| ID | Status |
|---|---|
| F-01 board Overall showed healthy when reads failed | Fixed (Overall = worst station) |
| F-02 developer links pointed at `main` | Fixed (point at `devtools-webapp` until PR #2 merges) |
| F-03 Run E copy didn't match `EVIDENCE.md` | Fixed |
| F-04 limits section showed 6 of 8 | Fixed |
| F-05 to F-07 drop-down click, keyboard and focus rings | Fixed |
| F-08 contrast | Fixed (axe: 0 violations) |
| F-09 broken no-WebGL fallback | Fixed |
| F-10 hold-to-confirm under reduced motion | Fixed (own 1.2 s timer) |
| F-11 always-running CSS loops; F-16 background polling | Fixed (paused while the tab is hidden) |
| F-12 third-party scripts without SRI | Partly fixed (static CDN tags carry SRI; the three.js module import is not pinned) |
| F-13 hosting and CSP | Open (needs a host) |
| F-14 `innerHTML` sources | Info; no injection found |
| F-15 unguarded `localStorage` | Fixed |
| F-17 three.js weight and WebGL cost | Partly fixed (DPR 1 on phones, default power preference); page weight about 437 KB with WebGL |
| F-18 font-swap layout shift (CLS 0.066, budget 0.05) | Open |
| F-19 Uses-card animations on the wrong element | Fixed |
| F-20 to F-24 tabs, FAQ, tooltip, accessible names, headings | Fixed |
| F-25 live regions | Partly fixed (carousel count updates only on change; no status-change announcer) |
| F-26 focus hidden under the fixed nav | Open |
| F-27 colour literals outside tokens | Fixed (`check-tokens.mjs` now scans literals) |
| F-28 "one dark card per view"; F-29 Pip beside danger | Fixed (decisions A1, A2 in the skill) |
| F-30 status language | Fixed |
| F-31 small copy inaccuracies | Partly fixed |
| F-32 moodboard stale statements; F-33 `EVIDENCE.md` date | Fixed |
| F-34 dead code, duplication | Partly fixed (dead code removed; no shared module yet) |

The design-system skill (`.kiro/skills/wrackline-design-system`) is at version 0.4 with the audit's 18 updates and
decisions A1 to A8, which are marked `default` until the owner approves them.

## Dependencies

`npm audit` reports 7 advisories. The critical ones are in dev-only test tooling (vitest's tinypool); the others are in
zod, viem's `ws` and `@hono/node-server`. The reviewer found none reachable in how Wrackline runs them. Upgrading
(vitest 5, zod) is open.

## Before mainnet or a public deployment

1. Fix C-01 to C-05 (and C-07, C-08, C-10), redeploy, and repeat the live runs.
2. Meter reads in the public API (A-02) and add deadlines (A-12) before hosting it.
3. Fix the packaging findings S-21 to S-26 before publishing the SDK to npm.
4. Get an independent audit.
