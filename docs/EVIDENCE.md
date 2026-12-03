# Evidence

**This file is intentionally empty of results.** No live run has been performed, so there is nothing true to put in
the tables. Do not fill a row from memory, from a screenshot, or from this repository's tests. Fill it only by pasting
the unedited output of `script/evidence.sh` after a run, and mark mock runs as mock.

Rules:

1. Every hash in a row must have been read back from a chain by `script/evidence.sh`, which exits 0 only if every hop
   verifies.
2. A run whose origin was `WracklineEmitter` goes in the **mock** table, and the `MOCK ORIGIN` notice stays attached.
3. A mock run is evidence that the reactive loop and the gate work. It is **not** evidence of Cleara or Talos integration.
4. A failed or partial run is recorded as such, with the row left as `UNVERIFIED` or `FAIL`. Do not delete it.

## Deployment

| Contract | Chain | Address | Deploy tx |
|---|---|---|---|
| `WracklineWatch` | Reactive Lasna 5318007 | _not deployed_ | |
| `WracklineGate` | Base Sepolia 84532 | _not deployed_ | |
| `WracklineEmitter` (mock) | _not deployed_ | | |

## Run A: mock origin

Date, deployer, mode (`ORIGIN_MODE`): _not run_

```
(paste script/evidence.sh --mock output here, unedited)
```

| Hop | Chain | Transaction | Verified by |
|---|---|---|---|
| Origin event (mock) | | | |
| Reactive `react()` | Lasna | | |
| System contract delivery record | Lasna | | |
| Destination payout (`Wracklined`) | Base Sepolia | | |
| State delta (beneficiary balance) | Base Sepolia | | |

## Run B: real origin

Which origin, who emitted the event, date: _not run. Needs Cleara's debtor and signer, or Talos' relayer._

```
(paste script/evidence.sh output here, unedited, without --mock)
```

## Run C: failure demonstration (optional)

An unfunded watch, an event, the counters, then recovery with `depositTo`. _not run_

## Run D: reclaim

A commitment that never matched, reclaimed after its delay. _not run_

## What is already independently verifiable without a run

These are facts about the origins, readable today with `script/preflight.sh origins` and recorded in
`docs/ORIGINS.md`. They are not evidence of Wrackline working.

| Fact | Where |
|---|---|
| Cleara adapter has code and contains the nine-field event topic | `preflight.sh origins` |
| Talos vault has code and contains both event topics | `preflight.sh origins` |
| A real Talos recovery log exists: tx `0xd80de353b8550a25e46baa6924d9901df5f1034b476e8b75b627b4831759729d`, block 45,415,067, amount 119,400,000 | `evidence.sh` hop 1 verified it against the chain |
