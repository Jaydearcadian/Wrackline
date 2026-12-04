# Security

> An internal review, not an independent audit. What it covered, what it found, what was fixed before the redeploy, and what is still open.

> **Internal review, not an independent audit.** The review was run by the same AI agent that wrote the code: five review passes, fix passes, and a second, adversarial
> review of the contract fixes. Treat it as a pre-audit. Wrackline is testnet only, holds no keys and signs nothing on a
> server. One operator controls every contract.

The full record is [`docs/AUDIT.md`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/AUDIT.md), with the per-area reports in
[`docs/audit/`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/audit/). The reports describe the code **before** the fixes; AUDIT.md has the current status.

## What was reviewed

| Area | Findings | Fixed | Partly fixed or documented | Open |
|---|---|---|---|---|
| Contracts (`src/`) | C-01 to C-16 | 14 | 2 (C-02's spam residual is R-02; C-09 is a design limit) | 0 |
| Review of the contract fixes | R-01 to R-05 | 2 (R-01, R-05) | 2 (R-02, R-03 documented) | 0 |
| SDK | S-01 to S-32 | 31 | 1 (S-23: ABI `internalType` not stripped) | 0 |
| MCP and API | A-01 to A-18 | 18 | 0 | 0 |
| Web app | W-01 to W-13 | 13 | 0 | 0 |
| Scripts and CI | X-01 to X-14 | 13 | 0 | 0 (X-14 was a clean secret scan) |
| Landing page and design system | F-01 to F-35 | 32 | 2 (F-13 inline styles; F-17 first-frame task) | 0 (F-14, F-35 verified OK) |

R-02 is counted as documented in that table and as open under [What is still open](#open): it has a mitigation, not a fix.

## How it was checked

- Every in-scope file read by a reviewer, and Slither on the contracts (28 results before, triaged).
- One Foundry proof-of-concept test per contract finding, in `test/audit_poc/`. They now pass **because the attack
  fails**. `test/review/` holds the second review's tests.
- Probes against the live testnets and a local API and MCP server; headless Chromium with axe-core for the web app and
  the landing page.
- After the redeploy, the C-01, C-03 and R-01 attacks were simulated against the live contracts. Each reverts:
  `AmountTooLarge`, `InsufficientBalance`, `ReleasableByProof`.

Results recorded on 2026-12-04, from AUDIT.md:

| Check | Result |
|---|---|
| `forge test` | 249 passed, 0 failed, 11 skipped (fork tests that need an RPC) |
| SDK, API, MCP and skill tests, offline | 336 passed, 44 skipped (live tests) |
| The same, live (`WRACKLINE_LIVE=1`) | 379 passed, 1 failed on a public-RPC rate limit; that file passes 88 of 88 on a re-run |
| Web app browser smoke test | 17 of 17, 0 axe violations, 0 CSP violations, nothing broadcast |
| `script/preflight.sh all` on the new release stack | 22 passed, 0 failed |
| `script/evidence.sh` on the post-audit Cleara and Talos runs | exit 0, every hop verified, REAL ORIGIN |
| `npm audit` | 0 vulnerabilities (was 7) |

## The serious findings

| ID | Severity | Issue | Fix |
|---|---|---|---|
| C-01 | **Critical** | An unchecked `uint256` to `int256` cast in netting: anyone could forge a debt and take any depositor's balance, and amounts of 2^255 or more bricked the epoch | Amounts capped at 2^128 − 1 in the ledger (`AmountTooLarge`), a checked cast, out-of-range amounts rejected by the engine without reverting, and the netting run in a try/catch self-call that fails the epoch instead of `react()` |
| C-03 | **High** | A throwaway address with no deposit registered an IOU to a debtor, netting away the debtor's real debt | `register` locks the debtor's amount in the vault (`InsufficientBalance` if short); `applyNetting` pays only from locks. Shown live in Run Ib |
| C-02 | Medium | The participant cap was enforced only inside `react()`, so epochs could be filled with spam | The ledger enforces it at registration. The residual is R-02 |
| C-04 | Medium | A redelivered `ObligationRegistered` was counted twice and the real one dropped | Stored per `(epoch, seq)`; duplicates ignored |
| C-05 | Medium | Commitment keys could be squatted, blocking the real sponsor | The commitment id includes the sponsor; the callback records a proof and anyone sends `release` |
| R-01 | Medium | With proof and payout in separate transactions, a sponsor could reclaim a commitment whose event had been proven, if nobody had released it yet | The gate keeps every proof per key and `reclaim` reverts `ReleasableByProof` while one would release the commitment. Simulated live in Run 1b |

The Low and Info findings (C-06 to C-16, R-03, R-05) are in [`docs/AUDIT.md`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/AUDIT.md). What each change
means for callers is in [`docs/audit/CONTRACT_CHANGES.md`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/audit/CONTRACT_CHANGES.md).

## The redeploy

Every Wrackline contract changed and was redeployed on 2026-12-04, from commit `d11f556`. The Cleara and Talos origins
were not redeployed: the fixes are all in Wrackline's own contracts. The live runs were repeated on the new contracts
([Post-audit runs](../evidence/post-audit.md)). The SDK's `DEPLOYMENTS` names the new contracts, and the pre-audit ones
are kept as `PRE_AUDIT_DEPLOYMENTS` for the historical evidence only ([Deployments](../reference/deployments.md)).

## What is still open

From AUDIT.md, before mainnet or any public deployment:

1. **An independent audit.** Nothing here replaces one.
2. **R-02:** epoch griefing in clearing. Mitigation: a member allowlist (not built) or a large `MIN_AMOUNT`, and
   monitoring the engine's and vault's funding. [How net works](net.md#griefing).
3. **F-13, F-17:** inline styles under the landing page's CSP, and the hero scene's first-frame cost on real devices.
4. **S-23:** strip `internalType` from the generated ABIs to cut bundle size.
5. **Independence.** The origins are the owner's code, run by the same operator.

## Design properties that hold

- Nothing in the SDK, MCP server or API holds a key or signs. Writes are unsigned transactions for the caller's wallet;
  the one broadcast path (off by default) accepts only signed, allowlisted calls. [SDK: the write path](../build/sdk.md#write).
- Neither server accepts an RPC URL from a caller.
- The gate has no owner, no pause and no rescue. A guardian on the origin chain can freeze but never unfreeze.
- Error messages never carry the RPC URL or the request body, and on-chain text is labelled untrusted.
