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
- After the 2026-12-04 redeploy, the C-01, C-03 and R-01 attacks were simulated against the live contracts. Each
  reverts: `AmountTooLarge`, `InsufficientBalance`, `ReleasableByProof`. In the 2026-12-05 native runs the same three
  attacks were sent as real transactions, and each was mined and reverted with the same error
  ([attacks](../evidence/native.md#attacks)).

Results recorded on 2026-12-04, after the fixes and the redeploy, from AUDIT.md:

| Check | Result |
|---|---|
| `forge test` | 249 passed, 0 failed, 11 skipped (fork tests that need an RPC) |
| SDK, API, MCP and skill tests, offline | 336 passed, 44 skipped (live tests) |
| The same, live (`WRACKLINE_LIVE=1`) | 379 passed, 1 failed on a public-RPC rate limit; that file passes 88 of 88 on a re-run |
| Web app browser smoke test | 17 of 17, 0 axe violations, 0 CSP violations, nothing broadcast |
| `script/preflight.sh all` on the new release stack | 22 passed, 0 failed |
| `script/evidence.sh` on the post-audit settlement and saga runs (Runs 1b, 2b) | exit 0, every hop verified, REAL ORIGIN |
| `npm audit` | 0 vulnerabilities (was 7) |

Re-run on 2026-12-05, after the native-origin redeploy (offline suites only):

| Check | Result |
|---|---|
| `forge test` | 249 passed, 0 failed, 11 skipped (fork tests that need an RPC) |
| `npm test`: SDK, API, MCP and skill | 335 passed, 43 skipped (live tests) |
| `npm test`: web app | 136 passed, 5 skipped |
| `script/evidence.sh` on the 11 native-origin release runs | exit 0 each, REAL ORIGIN ([Native runs](../evidence/native.md#release)) |

## The serious findings

| ID | Severity | Issue | Fix |
|---|---|---|---|
| C-01 | **Critical** | An unchecked `uint256` to `int256` cast in netting: anyone could forge a debt and take any depositor's balance, and amounts of 2^255 or more bricked the epoch | Amounts capped at 2^128 − 1 in the ledger (`AmountTooLarge`), a checked cast, out-of-range amounts rejected by the engine without reverting, and the netting run in a try/catch self-call that fails the epoch instead of `react()` |
| C-03 | **High** | A throwaway address with no deposit registered an IOU to a debtor, netting away the debtor's real debt | `register` locks the debtor's amount in the vault (`InsufficientBalance` if short); `applyNetting` pays only from locks. Sent on-chain in clearing-e0: a `register` with no deposit reverted `InsufficientBalance` |
| C-02 | Medium | The participant cap was enforced only inside `react()`, so epochs could be filled with spam | The ledger enforces it at registration. The residual is R-02 |
| C-04 | Medium | A redelivered `ObligationRegistered` was counted twice and the real one dropped | Stored per `(epoch, seq)`; duplicates ignored |
| C-05 | Medium | Commitment keys could be squatted, blocking the real sponsor | The commitment id includes the sponsor; the callback records a proof and anyone sends `release` |
| R-01 | Medium | With proof and payout in separate transactions, a sponsor could reclaim a commitment whose event had been proven, if nobody had released it yet | The gate keeps every proof per key and `reclaim` reverts `ReleasableByProof` while one would release the commitment. Sent on-chain in reclaim-after-proof-r3: it reverted `ReleasableByProof` |

The Low and Info findings (C-06 to C-16, R-03, R-05) are in [`docs/AUDIT.md`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/AUDIT.md). What each change
means for callers is in [`docs/audit/CONTRACT_CHANGES.md`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/audit/CONTRACT_CHANGES.md).

## The redeploy

Every Wrackline contract changed and was redeployed on 2026-12-04, from commit `d11f556`, and the live runs were
repeated on the new contracts ([Post-audit runs](../evidence/post-audit.md)). Those runs still used the first settlement
origin and the first saga origin, earlier contracts Wrackline did not write.

On 2026-12-05 Wrackline's own `SettlementDesk`, `SagaDesk` and `TestUSD` replaced those origins, and every stack was
redeployed on them ([Native runs](../evidence/native.md)). The audit findings were not re-reviewed for the new origin
contracts. The SDK's `DEPLOYMENTS` names the 2026-12-05 contracts. The earlier sets are kept as
`RETIRED_DEPLOYMENTS.postAudit` and `RETIRED_DEPLOYMENTS.preAudit` for the historical evidence only
([Deployments](../reference/deployments.md)).

## What is still open

From AUDIT.md, before mainnet or any public deployment:

1. **An independent audit.** Nothing here replaces one.
2. **R-02:** epoch griefing in clearing. Mitigation: a member allowlist (not built) or a large `MIN_AMOUNT`, and
   monitoring the engine's and vault's funding. [How net works](net.md#griefing).
3. **F-13, F-17:** inline styles under the landing page's CSP, and the hero scene's first-frame cost on real devices.
4. **S-23:** strip `internalType` from the generated ABIs to cut bundle size.
5. **Independence.** The origins are Wrackline's own demo contracts, run by the same operator: the runs show the pieces
   work together, not an independent third party's settlement.
6. **O-01, from the origins review (2026-12-05).** A settlement's obligation id binds the debtor and the label but not
   the creditor or the token, and the desk accepts any token. A debtor can settle with its own worthless token, paid to
   its own second account, and release every payout committed to that obligation; once the proof lands the sponsor can
   no longer reclaim. Fix proposed: bind the creditor and token into the id (a release-stack redeploy). Until then a
   settlement payout trusts its debtor. The other origin findings are by design: a saga's agent alone picks its outcome
   (O-02), TestUSD mints freely (O-03), and anyone may roll a saga back after its deadline (O-04).
   Tests: [`test/review/OriginsReview.t.sol`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/test/review/OriginsReview.t.sol).

## Design properties that hold

- Nothing in the SDK, MCP server or API holds a key or signs. Writes are unsigned transactions for the caller's wallet;
  the one broadcast path (off by default) accepts only signed, allowlisted calls. [SDK: the write path](../build/sdk.md#write).
- Neither server accepts an RPC URL from a caller.
- The gate has no owner, no pause and no rescue. A guardian on the origin chain can freeze but never unfreeze.
- Error messages never carry the RPC URL or the request body, and on-chain text is labelled untrusted.
