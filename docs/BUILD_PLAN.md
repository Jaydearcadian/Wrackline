# Build plan

Written 2026-12-03. **Cutoff: 2026-12-05 21:00 WAT (UTC+1), which is 20:00 UTC.** The owner confirmed the time. The
required submission fields are still **not confirmed**: read them on the DoraHacks page first. At the time of writing
about 48 hours remained. Plan to be submitted by **2026-12-05 17:00 WAT** and treat the last four hours as buffer for
the platform, not for work. If anything slips, cut from the bottom of each gate.

## Where things stand

**Updated 2026-12-03 ~20:50 WAT.** Gates 0, 1, 2 and 3 are done. See `docs/EVIDENCE.md`.

| Done and verified | Not done |
|---|---|
| Contracts, 94 offline tests, 11 fork tests, three invariants, mutation checks | Developer resources (SDK, MCP, skill), if scoped in |
| Live deployment on Sepolia, Base Sepolia and Lasna, 19 preflight checks passing. Failure demonstration done | Demo video |
| Two live end-to-end runs with REAL origin code (Cleara, Talos), both verified by `evidence.sh` | DoraHacks submission, and reading its required fields |
| Delivery through the real callback proxy confirmed. Live reclaim done. Repo pushed | |
| Full documentation set | |

## Gates

Each gate has a pass condition that is a command or a transaction hash, not an opinion. A failed gate has a stated
fallback. Do not carry a failed gate forward silently.

### Gate 0. Ground rules (15 minutes, tonight)

- [ ] Open the DoraHacks page. Record the deadline with timezone, the required fields (repo, video, README), and the
      track. **Fallback if the deadline is tonight:** skip to Gate 3 using the existing artifacts.
- [ ] Create a throwaway deployer wallet with `cast wallet new` and import it into a keystore
      (`cast wallet import wrackline --interactive`). Never put a key in a file or in chat.
- [ ] `script/preflight.sh origins` exits 0 on your machine.

### Gate 1. Funding (30 to 60 minutes)

- [ ] Fund the deployer with Ethereum Sepolia ETH and Base Sepolia ETH from public faucets.
- [ ] Convert ETH to REACT by sending Sepolia ETH to the Reactive faucet contract
      (`0x9b9BB25f1A81078C544C829c5EB7822d747Cf434` on Sepolia). **Never more than 5 ETH in one transaction. Any excess
      is lost.** The docs say it may take a few minutes.
- [ ] Pass: `cast balance <deployer> --rpc-url https://lasna-rpc.rnk.dev/` is above 8 REACT (5 funds the watch, the rest pays deployment gas).
- **Fallback:** if REACT does not arrive within an hour, report it in Reactive's Telegram and move to Gate 3 with the
  fork-test evidence clearly labelled as such.

### Gate 2. First live loop, mock origin (the decisive gate)

Run `docs/RUNBOOK.md` steps 1 to 10 with `ORIGIN_MODE=mock`: a mock watch and gate of their own, driven from the mock
emitter's deployer (the only account that can emit). There is no mode that puts the mock and the real origins in one
watch (audit C-06); the real-origin watch is a separate deployment with `ORIGIN_MODE=real` (Gate 3).

- [ ] Pass: `script/evidence.sh ... --release-tx ... --mock` exits 0, meaning every hop was read back from a chain,
  including the release transaction that paid.
- [ ] Pass: `script/preflight.sh health` shows zero debt for both contracts.
- **Fallback if no callback lands in 15 minutes:** work the `RUNBOOK.md` troubleshooting list in order (gas, debt,
  recipient code, authorisation). Do not redeploy first. Redeploying burns the one-shot `setGate`.
- **If it is still failing after 2 hours:** downgrade the submission from "working end to end" to "built, tested on
  forks, live delivery not demonstrated", and say so. That is the only outcome fully under your control.

### Gate 3. Real origin attempt (only after Gate 2 passes)

- [ ] Ask Talos' and Cleara's operators for a fresh event, or run one if you hold the keys. A Talos
      `triggerRollbackByCommittedRoute` needs a relayer key. A Cleara `executeSettlement` needs its debtor and a signed
      authorisation.
- [ ] Commit before they run it. A watch deployed in `real` mode must already exist.
- [ ] Pass: `script/evidence.sh ...` (no `--mock`) exits 0.
- **Fallback:** the mock run from Gate 2, with `MOCK ORIGIN` on every row, plus the real-origin facts in
  `docs/ORIGINS.md`. Do not blur the two.

### Gate 4. Failure demonstration (optional, 20 minutes, high credibility)

- [ ] Deploy a second watch deliberately unfunded, emit one event, show `seen` stays 0 or debt is non-zero, fund it
      with `depositTo`, and show recovery. This is the silent-failure case the primitive actually has.

### Gate 5. Submission (leave 3 hours)

- [ ] Fill `docs/EVIDENCE.md` from `evidence.sh` output, nothing else.
- [ ] Record a 3-minute video (see `docs/SUBMISSION.md` for the script).
- [ ] Push the repository, public, with the README's status table accurate.
- [ ] Submit on DoraHacks. Re-read the page after submitting.

## Schedule

| When (WAT, UTC+1) | Work |
|---|---|
| Dec 3 evening | Gate 0, start Gate 1 |
| Dec 4 morning | Finish Gate 1, run Gate 2 (the decisive gate) |
| Dec 4 afternoon | Send the Gate 3 request to the origin operators, in parallel with Gate 4 |
| Dec 4 evening | Fill `EVIDENCE.md` from `evidence.sh`, record the video |
| Dec 5 morning | Final README pass, push |
| Dec 5 by 17:00 | **Submit.** Re-read the DoraHacks page after submitting |
| Dec 5 21:00 | Cutoff |

Hard rule (Gate 2 has since PASSED, see `docs/EVIDENCE.md`; kept for the record): if Gate 2 had not passed by **Dec 4 18:00 WAT**, switch the submission to the downgraded claim in
`docs/SUBMISSION.md` ("built and tested against forks, live delivery not demonstrated") and spend the remaining time on
the video and the documents, not on more debugging.

## Cut list, in the order to drop things

1. Gate 4 (failure demonstration).
2. Gate 3 (real origin). The mock run with honest labels still demonstrates the loop.
3. The third origin event (`SagaRolledBack`), if it complicates a deploy. Use `ORIGIN_MODE=mock`.
4. Never cut: Gate 2, the status table, the `MOCK` labels, `docs/DEVIATIONS.md`.

## What would make the plan wrong

- The platform's real cutoff differs from the confirmed 21:00 WAT, or DoraHacks closes edits earlier than submissions.
- Testnet REACT is unavailable for a long stretch.
- Reactive's signer does not deliver to the Base Sepolia proxy in the time available. Callback delivery latency is not
  documented. Note: the earlier notes disagreed about whether Reactive latency is about 1 or 7 seconds. Nothing here
  depends on either number.
