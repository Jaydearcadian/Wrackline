# Submission checklist

Confirm the track and required fields on the DoraHacks page before relying on any of this. The cutoff is
**2026-12-05 21:00 WAT**. The track and fields could not be verified from here beyond Reactive's blog, which lists three tracks.

## Before you submit

- [ ] Cutoff is **2026-12-05 21:00 WAT** (confirmed). Required fields read from the DoraHacks page and noted here: ________________
- [ ] Submitted by **17:00 WAT**, four hours before the cutoff
- [ ] Track chosen: ________________
- [ ] `forge test` passes on a clean clone (`git clone --recurse-submodules`)
- [ ] `script/preflight.sh origins` exits 0
- [x] `docs/EVIDENCE.md` contains output from `script/evidence.sh` (runs 1 and 2, both exit 0)
- [x] Run D (reclaim) completed and recorded in `docs/EVIDENCE.md`
- [x] Run E (failure and recovery) completed and recorded
- [ ] `README.md` status table matches reality (re-read every row against `docs/EVIDENCE.md`)
- [ ] No private key, keystore or `.env` in the repository (`git log -p | grep -i "private"` and `git status`)
- [ ] Repository is public and the submission links to it
- [ ] The video is under three minutes and does not claim more than the evidence shows

## Claims you may make

Only if the matching evidence exists. Otherwise use the weaker sentence.

| If you have | You may say |
|---|---|
| Runs 1 and 2 verified (you do) | "On live testnets, a settlement executed through Cleara's own adapter and a full recovery in Talos's own vault each released a pre-funded payout on Base Sepolia, delivered by Reactive Network, with every hop read back from the chains." |
| Always add | "The Cleara and Talos contracts are the owner's, unmodified, freshly deployed for this buildathon. They are not independent systems." |
| A mock run (none yet) | "The loop works with a mock origin that emits Cleara's exact event." Say MOCK. |
| Nothing live | "Built and tested against forks of the real networks. A live deployment has not been demonstrated." |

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
| 2:10 | `docs/EVIDENCE.md` Run E table | An unfunded watch: the first event works, the second vanishes, funding fixes only what comes next. This is the strongest honest moment |
| 2:30 | The limits section of the README | The four limits, read out. This is the part that earns trust |
| 2:50 | Repo link | Stop |

## Questions to prepare for

1. *Are the origins independent?* No. The same operator owns Wrackline, Cleara and Talos and redeployed the latter two for this run. Say so first, before anyone asks.
   *Why not use the existing deployments?* Their operator keys are not held here. The built runtime sizes match them exactly.
2. *Does the gate verify the origin event itself?* No. It trusts Reactive's log feed through the authenticated proxy.
3. *What stops a sponsor draining beneficiaries?* Commitments are one-shot, funds are escrowed in the gate, and the sponsor
   cannot reclaim before `reclaimAfter`. The sponsor can still reclaim after, even if the event is late.
4. *Why not use `reactive-test-lib`?* It models only the deprecated `Callback` event.
5. *What breaks silently?* An unfunded watch or gate. The counters and `preflight.sh health` exist for that.
6. *Is delivery really through Reactive?* Yes: see the "delivered through the callback proxy" row. The sender is Reactive's relayer calling `deliverCallback` on the proxy. `getCallbacks` returned empty and is not relied on.
