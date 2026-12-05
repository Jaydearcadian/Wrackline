# Build plan

Written 2026-12-03, updated 2026-12-05. **Cutoff: 2026-12-05 21:00 WAT (UTC+1), which is 20:00 UTC.** The owner
confirmed the time. Read the required submission fields on the DoraHacks page before submitting. Plan to submit by
**17:00 WAT** and keep the last hours as buffer for the platform.

## Where things stand (2026-12-05)

| Gate | Pass condition | State |
|---|---|---|
| 0. Ground rules | deadline recorded, keystore created, `script/preflight.sh origins` exits 0 | done |
| 1. Funding | Sepolia ETH, Base Sepolia ETH, REACT on Lasna through the faucet (never more than 5 ETH per transaction) | done |
| 2. First live loop | `script/evidence.sh` exits 0 on a live run | done on 2026-12-03, again on 2026-12-04 and 2026-12-05 |
| 3. Real origin | `evidence.sh` labels the origin `REAL ORIGIN` | done: first on the earlier origin contracts, now on Wrackline's own desks (11 runs on 2026-12-05) |
| 4. Failure demonstration | an unfunded watch goes silent, funding fixes only new events | done (Run E, 2026-12-03) |
| 5. Submission | evidence filled from `evidence.sh`, video, public repo, DoraHacks entry | evidence done; video and DoraHacks entry not done |

Since the original plan, the build also gained the breaker, detection and clearing stacks, the SDK, MCP server, HTTP
API, agent skill and web app, an internal audit with fixes, and native origins. See [`README.md`](../README.md) and
[`EVIDENCE.md`](EVIDENCE.md).

## What remains

- [ ] Record a 3-minute video ([`SUBMISSION.md`](SUBMISSION.md) has the script).
- [ ] Check the README's status table against the chains once more (`script/preflight.sh all`).
- [ ] Submit on DoraHacks. Re-read the page after submitting.

## Rules that still apply

- Every pass condition is a command or a transaction hash, not an opinion.
- Never cut the status table, the `MOCK` labels or [`DEVIATIONS.md`](DEVIATIONS.md).
- Do not redeploy a watch to fix a missing callback before working the [`RUNBOOK.md`](RUNBOOK.md) troubleshooting list:
  `setGate` is one-shot.

## What would make the plan wrong

- The platform's real cutoff differs from the confirmed 21:00 WAT, or DoraHacks closes edits earlier than submissions.
- Testnet REACT or the public RPCs are unavailable for a long stretch.

Callback latency, unknown when the plan was written, has since been measured: 1 to 2 s from origin block to destination
block on the 2026-12-05 runs.
