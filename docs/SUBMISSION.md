# Submission checklist

Confirm the track and required fields on the DoraHacks page before relying on any of this. The cutoff is
**2026-12-05 21:00 WAT**. The track and fields could not be verified from here beyond Reactive's blog, which lists three tracks.

## Before you submit

- [ ] Cutoff is **2026-12-05 21:00 WAT** (confirmed). Required fields read from the DoraHacks page and noted here: ________________
- [ ] Submitted by **17:00 WAT**, four hours before the cutoff
- [ ] Track chosen: ________________
- [ ] `forge test` passes on a clean clone (`git clone --recurse-submodules`)
- [ ] `script/preflight.sh origins` exits 0
- [ ] `docs/EVIDENCE.md` contains output pasted from `script/evidence.sh`, with mock runs marked as mock
- [ ] `README.md` status table matches reality (re-read every row against `docs/EVIDENCE.md`)
- [ ] No private key, keystore or `.env` in the repository (`git log -p | grep -i "private"` and `git status`)
- [ ] Repository is public and the submission links to it
- [ ] The video is under three minutes and does not claim more than the evidence shows

## Claims you may make

Only if the matching evidence exists. Otherwise use the weaker sentence.

| If you have | You may say |
|---|---|
| Run A (mock) verified | "The reactive loop and the gate work end to end on Lasna and Base Sepolia, using a mock origin that emits Cleara's exact event." |
| Run B verified | "A real Cleara settlement / Talos recovery released a payout on Base Sepolia." |
| Neither | "Built and tested against forks of the real networks. A live deployment has not been demonstrated." |

## Claims you must not make

- That it settles obligations, guarantees recovery, or detects missed events.
- That a mock run proves Cleara or Talos integration.
- That `requested` means a callback was delivered.
- That the code is audited, or safe for real funds.
- "Production-ready" in any form.

## Three-minute video script

Pre-record. Run the commands beforehand and show the verified output rather than waiting on a live network.

| Time | Show | Say |
|---|---|---|
| 0:00 | `README.md` top and the diagram | What it does, in one sentence |
| 0:20 | `docs/DEVIATIONS.md` table | "The planning notes had the wrong event signature. Here is what the chains actually said." |
| 0:50 | `forge test` summary and the mutation table in `docs/VERIFICATION.md` | What was tested, and that mutations were caught |
| 1:20 | Commit on Base Sepolia, the origin event, the `evidence.sh` table | The hops, each read back from a chain. Say MOCK if it is mock |
| 2:10 | `script/preflight.sh health` | Counters and debt, and that failure here is silent |
| 2:30 | The limits section of the README | The four limits, read out. This is the part that earns trust |
| 2:50 | Repo link | Stop |

## Questions to prepare for

1. *Why is the mock the origin?* Because a fresh real event needs keys the operators hold. Say so.
2. *Does the gate verify the origin event itself?* No. It trusts Reactive's log feed through the authenticated proxy.
3. *What stops a sponsor draining beneficiaries?* Commitments are one-shot, funds are escrowed in the gate, and the sponsor
   cannot reclaim before `reclaimAfter`. The sponsor can still reclaim after, even if the event is late.
4. *Why not use `reactive-test-lib`?* It models only the deprecated `Callback` event.
5. *What breaks silently?* An unfunded watch or gate. The counters and `preflight.sh health` exist for that.
