# Submission checklist

Confirm the track and required fields on the DoraHacks page before relying on any of this. The cutoff is
**2026-12-05 21:00 WAT**. The track and fields could not be verified from here beyond Reactive's blog, which lists three tracks.

## Before you submit

- [ ] Cutoff is **2026-12-05 21:00 WAT** (confirmed). Required fields read from the DoraHacks page and noted here: ________________
- [ ] Submitted by **17:00 WAT**, four hours before the cutoff
- [ ] Track chosen: ________________
- [ ] `forge test` passes on a clean clone (`git clone --recurse-submodules`)
- [ ] `script/preflight.sh origins` exits 0
- [x] `docs/EVIDENCE.md` contains output from `script/evidence.sh`: 11 release runs on the native origins on
      2026-12-05, each exit 0
- [x] Reclaim when no event comes: 3 commitments reclaimed on 2026-12-05 (and Run D earlier)
- [x] Run E (failure and recovery) completed and recorded
- [x] 26 attack transactions sent on-chain and reverted (`docs/evidence/native/SUMMARY.md`)
- [x] Audit O-01 fixed and shown live: fake-settlement-f1 was proven and refused (`WrongKey`)
- [x] Playground breaker: a visitor tripped it, it froze in 1 s, and the visitor lifted it after the timelock
- [x] Freeze: 2 decision runs and 2 detection runs, a below-cap control that froze nothing, and 3 timelocked unfreezes
- [ ] `README.md` status table matches reality (re-read every row against `docs/EVIDENCE.md`)
- [ ] No private key, keystore or `.env` in the repository (`git log -p | grep -i "private"` and `git status`)
- [ ] Repository is public and the submission links to it
- [ ] The video is under three minutes and does not claim more than the evidence shows

## Claims you may make

Only if the matching evidence exists. Otherwise use the weaker sentence.

| If you have | You may say |
|---|---|
| The 2026-12-05 runs verified (you do) | "On live testnets, 5 settlements and 5 saga outcomes each released a pre-funded payout on Base Sepolia, delivered by Reactive Network 1 to 2 seconds after the origin block, with every hop read back from the chains. 26 attack transactions were sent and all reverted." |
| Always add | "The origin contracts are Wrackline's own demo contracts, and one operator controls everything. They are not independent systems." |
| A mock run (none yet) | "The loop works with a mock origin that emits the `SettlementDesk` event shape." Say MOCK. |
| Nothing live | "Built and tested against forks of the real networks. A live deployment has not been demonstrated." |

## Claims you must not make

- That it settles obligations, guarantees recovery, or detects missed events.
- That a mock run proves a real settlement or saga happened.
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
| 1:20 | Commit on Base Sepolia, the origin event, the `evidence.sh` table, the attack table in `docs/EVIDENCE.md` | The hops, each read back from a chain, and the attacks that reverted. Say MOCK if it is mock |
| 2:10 | `docs/EVIDENCE.md` Run E table | An unfunded watch: the first event works, the second vanishes, funding fixes only what comes next. This is the strongest honest moment |
| 2:30 | The limits section of the README | The four limits, read out. This is the part that earns trust |
| 2:50 | Repo link | Stop |

## Questions to prepare for

1. *Are the origins independent?* No. `SettlementDesk` and `SagaDesk` are Wrackline's own demo contracts, deployed and
   driven by the same operator. Say so first, before anyone asks. Their ids derive from the debtor or agent, so nobody
   else can produce an event for an obligation or saga.
2. *Does the gate verify the origin event itself?* No. It trusts Reactive's log feed through the authenticated proxy.
3. *What stops a sponsor draining beneficiaries?* Commitments are one-shot, funds are escrowed in the gate, and the sponsor
   cannot reclaim before `reclaimAfter`. Once a releasing proof is on the gate, `reclaim` reverts `ReleasableByProof`
   (sent live in reclaim-after-proof-r3). Before the proof lands, the sponsor can still reclaim after `reclaimAfter`.
4. *Why not use `reactive-test-lib`?* It models only the deprecated `Callback` event.
5. *What breaks silently?* An unfunded watch or gate. The counters and `preflight.sh health` exist for that.
6. *Can a debtor fake a settlement?* Not any more (audit O-01, fixed). The obligation id binds the debtor, creditor,
   token and label. Run fake-settlement-f1 tried it on-chain: the fake was delivered and proven, and the release with it
   reverted `WrongKey`. A saga payout still trusts its agent to report the outcome.
7. *Is delivery really through Reactive?* Yes: see the "delivered through the callback proxy" row. The sender is Reactive's relayer calling `deliverCallback` on the proxy. `getCallbacks` returned empty and is not relied on.
