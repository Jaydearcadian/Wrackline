# MCP tools

> All 40 tool definitions of @wrackline/mcp, with their inputs.

Generated from [`packages/mcp/src/tools.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/mcp/src/tools.ts), [`packages/api/openapi.json`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/api/openapi.json) at [`4cf4186`](https://github.com/Jaydearcadian/Wrackline/tree/4cf41867ad36a004b363285269637ba11d7997ee) (devtools-webapp, 2026-12-05).

40 tool definitions: 19 read, 20 prepare and 1 write. The write tool is not listed unless the operator sets `WRACKLINE_ENABLE_WRITE=1`. Inputs come from the OpenAPI document, which is generated from the same strict schemas the tools validate with: an unknown argument is an error.

| Tool | Kind | HTTP route |
|---|---|---|
| [`wrackline_get_deployments`](#wrackline_get_deployments) | Read | [`GET /v1/deployments`](api-routes.md#get-v1-deployments) |
| [`wrackline_diagnose_watch`](#wrackline_diagnose_watch) | Read | [`GET /v1/watch/diagnose`](api-routes.md#get-v1-watch-diagnose) |
| [`wrackline_get_watch_state`](#wrackline_get_watch_state) | Read | [`GET /v1/watch`](api-routes.md#get-v1-watch) |
| [`wrackline_get_gate_state`](#wrackline_get_gate_state) | Read | [`GET /v1/gate`](api-routes.md#get-v1-gate) |
| [`wrackline_get_commitment`](#wrackline_get_commitment) | Read | [`GET /v1/commitment`](api-routes.md#get-v1-commitment) |
| [`wrackline_verify_run`](#wrackline_verify_run) | Read | [`POST /v1/runs/verify`](api-routes.md#post-v1-runs-verify) |
| [`wrackline_find_receipts`](#wrackline_find_receipts) | Read | [`GET /v1/receipts`](api-routes.md#get-v1-receipts) |
| [`saga_get`](#saga_get) | Read | [`GET /v1/origins/saga`](api-routes.md#get-v1-origins-saga) |
| [`settlement_get_obligation`](#settlement_get_obligation) | Read | [`GET /v1/origins/obligation`](api-routes.md#get-v1-origins-obligation) |
| [`testusd_prepare_mint`](#testusd_prepare_mint) | Prepare (unsigned) | [`POST /v1/testusd/prepare/mint`](api-routes.md#post-v1-testusd-prepare-mint) |
| [`settlement_prepare_settle`](#settlement_prepare_settle) | Prepare (unsigned) | [`POST /v1/origins/prepare/settle`](api-routes.md#post-v1-origins-prepare-settle) |
| [`saga_prepare_open`](#saga_prepare_open) | Prepare (unsigned) | [`POST /v1/origins/prepare/saga-open`](api-routes.md#post-v1-origins-prepare-saga-open) |
| [`saga_prepare_end`](#saga_prepare_end) | Prepare (unsigned) | [`POST /v1/origins/prepare/saga-end`](api-routes.md#post-v1-origins-prepare-saga-end) |
| [`wrackline_simulate_transaction`](#wrackline_simulate_transaction) | Read | [`POST /v1/transactions/simulate`](api-routes.md#post-v1-transactions-simulate) |
| [`wrackline_get_transaction`](#wrackline_get_transaction) | Read | [`GET /v1/transaction`](api-routes.md#get-v1-transaction) |
| [`wrackline_send_signed_transaction`](#wrackline_send_signed_transaction) | Write (off by default) | [`POST /v1/transactions/send`](api-routes.md#post-v1-transactions-send) |
| [`wrackline_monitor`](#wrackline_monitor) | Read | [`GET /v1/monitor`](api-routes.md#get-v1-monitor) |
| [`breaker_diagnose`](#breaker_diagnose) | Read | [`GET /v1/breaker/diagnose`](api-routes.md#get-v1-breaker-diagnose) |
| [`breaker_get_scope`](#breaker_get_scope) | Read | [`GET /v1/breaker/scope`](api-routes.md#get-v1-breaker-scope) |
| [`breaker_get_vault`](#breaker_get_vault) | Read | [`GET /v1/breaker/vault`](api-routes.md#get-v1-breaker-vault) |
| [`playground_get`](#playground_get) | Read | [`GET /v1/playground`](api-routes.md#get-v1-playground) |
| [`playground_prepare_trip`](#playground_prepare_trip) | Prepare (unsigned) | [`POST /v1/playground/prepare/trip`](api-routes.md#post-v1-playground-prepare-trip) |
| [`playground_prepare_unfreeze`](#playground_prepare_unfreeze) | Prepare (unsigned) | [`POST /v1/playground/prepare/unfreeze`](api-routes.md#post-v1-playground-prepare-unfreeze) |
| [`breaker_prepare_trip`](#breaker_prepare_trip) | Prepare (unsigned) | [`POST /v1/breaker/prepare/trip`](api-routes.md#post-v1-breaker-prepare-trip) |
| [`breaker_prepare_unfreeze`](#breaker_prepare_unfreeze) | Prepare (unsigned) | [`POST /v1/breaker/prepare/unfreeze`](api-routes.md#post-v1-breaker-prepare-unfreeze) |
| [`breaker_prepare_rearm`](#breaker_prepare_rearm) | Prepare (unsigned) | [`POST /v1/breaker/prepare/rearm`](api-routes.md#post-v1-breaker-prepare-rearm) |
| [`breaker_prepare_handover`](#breaker_prepare_handover) | Prepare (unsigned) | [`POST /v1/breaker/prepare/handover`](api-routes.md#post-v1-breaker-prepare-handover) |
| [`clearing_diagnose`](#clearing_diagnose) | Read | [`GET /v1/clearing/diagnose`](api-routes.md#get-v1-clearing-diagnose) |
| [`clearing_get_epoch`](#clearing_get_epoch) | Read | [`GET /v1/clearing/epoch`](api-routes.md#get-v1-clearing-epoch) |
| [`clearing_preview`](#clearing_preview) | Read | [`POST /v1/clearing/preview`](api-routes.md#post-v1-clearing-preview) |
| [`clearing_prepare_register`](#clearing_prepare_register) | Prepare (unsigned) | [`POST /v1/clearing/prepare/register`](api-routes.md#post-v1-clearing-prepare-register) |
| [`clearing_prepare_close`](#clearing_prepare_close) | Prepare (unsigned) | [`POST /v1/clearing/prepare/close`](api-routes.md#post-v1-clearing-prepare-close) |
| [`clearing_prepare_deposit`](#clearing_prepare_deposit) | Prepare (unsigned) | [`POST /v1/clearing/prepare/deposit`](api-routes.md#post-v1-clearing-prepare-deposit) |
| [`clearing_prepare_unwind`](#clearing_prepare_unwind) | Prepare (unsigned) | [`POST /v1/clearing/prepare/unwind`](api-routes.md#post-v1-clearing-prepare-unwind) |
| [`wrackline_prepare_commit`](#wrackline_prepare_commit) | Prepare (unsigned) | [`POST /v1/prepare/commit`](api-routes.md#post-v1-prepare-commit) |
| [`wrackline_prepare_release`](#wrackline_prepare_release) | Prepare (unsigned) | [`POST /v1/prepare/release`](api-routes.md#post-v1-prepare-release) |
| [`wrackline_prepare_reclaim`](#wrackline_prepare_reclaim) | Prepare (unsigned) | [`POST /v1/prepare/reclaim`](api-routes.md#post-v1-prepare-reclaim) |
| [`wrackline_prepare_claim`](#wrackline_prepare_claim) | Prepare (unsigned) | [`POST /v1/prepare/claim`](api-routes.md#post-v1-prepare-claim) |
| [`wrackline_prepare_fund_watch`](#wrackline_prepare_fund_watch) | Prepare (unsigned) | [`POST /v1/prepare/fund-watch`](api-routes.md#post-v1-prepare-fund-watch) |
| [`wrackline_prepare_fund_gate`](#wrackline_prepare_fund_gate) | Prepare (unsigned) | [`POST /v1/prepare/fund-gate`](api-routes.md#post-v1-prepare-fund-gate) |

## wrackline_get_deployments

`read` · **Live deployments**

Return the addresses of the live testnet deployments (Wrackline watch and gate, the SettlementDesk and SagaDesk origins, TestUSD, the Reactive infrastructure). All testnet, unaudited. The origins are Wrackline's own demo contracts, deployed and driven by the same operator, so they are not independent.

No inputs.

## wrackline_diagnose_watch

`read` · **Diagnose a watch (silent-failure detector)**

Check whether a Wrackline watch on Reactive Lasna can still receive events. A watch that owes money stops receiving events with NO error anywhere. Observed live: a watch with no REACT still received its first event, then went into debt and lost every later one, and funding afterwards did not replay what was missed. Pass the gate to also cross-check the watch/gate binding and the gate's own debt. Defaults to the live watch and gate.

| Input | Type | Required | Notes |
|---|---|---|---|
| `watch` | address | no | Watch address on Lasna. Default: the live watch. |
| `gate` | address | no | Gate address on Base Sepolia. Default: the live gate when the watch is the live watch. |

## wrackline_get_watch_state

`read` · **Raw watch state**

Read a watch's counters (seen, requested, skipped*), active flag, bound gate, configured origins, REACT balance, reserves and debt.

| Input | Type | Required | Notes |
|---|---|---|---|
| `watch` | address | no |   |

## wrackline_get_gate_state

`read` · **Raw gate state**

Read a gate's trusted callback sender, service provider, minimum reclaim delay, released count, ETH balance and its debt at the callback proxy.

| Input | Type | Required | Notes |
|---|---|---|---|
| `gate` | address | no |   |

## wrackline_get_commitment

`read` · **Read a commitment**

Read one commitment on a gate. Identify it by `commitmentId`, or by (originChainId, originContract, key, sponsor, requiredTopic0) where key is the origin event's topic1 (a SettlementDesk obligation id or a SagaDesk saga id) and sponsor is the account that sent commit: commitment ids are bound to their sponsor and required outcome. `origin`, `label` and `party` (the debtor or agent) derive the key the way the desk does; a settlement key also needs `creditor` (and `token`, default TestUSD on Sepolia), because the obligation id binds both. Returns its status (None, Funded, Released, Reclaimed), amounts, keyId, createdSeq, required outcome, and whether it is reclaimable by the CHAIN's clock.

| Input | Type | Required | Notes |
|---|---|---|---|
| `gate` | address | no |   |
| `commitmentId` | bytes32 | no |   |
| `originChainId` | integer (0–9007199254740991) | no |   |
| `originContract` | address | no |   |
| `key` | bytes32 | no |   |
| `sponsor` | address | no | The account that sent commit. Needed unless commitmentId is given. |
| `requiredTopic0` | "any" \\| "sagaRecovered" \\| "sagaRolledBack" \\| "settlementExecuted" or bytes32 | no | Only this origin event releases the commitment: 'any' (default, any watched event for the key), 'sagaRecovered', 'sagaRolledBack', 'settlementExecuted', or a raw 32-byte topic0. |
| `origin` | "settlement" \\| "saga" | no | With `label` and `party`: derive the key as SettlementDesk.obligationIdOf / SagaDesk.sagaIdOf do. |
| `label` | string (1–31 chars) | no |   |
| `party` | address | no | The debtor (settlement) or agent (saga) that settles or ends it. |
| `creditor` | address | no | Settlement only: who the debtor pays. Part of the obligation id. |
| `token` | address | no | Settlement only: the token the debtor pays in. Default: TestUSD on Sepolia. |

## wrackline_verify_run

`read` · **Verify an end-to-end run from chain state**

Read one end-to-end run back from the chains: origin tx, the watch's reactive tx on Lasna, the CALLBACK tx on Base Sepolia (`destTx`, which carries the gate's Proven proof) and the RELEASE tx (`releaseTx`, which carries the Wracklined receipt and pays). Nothing you pass is trusted. Every hop is checked, including that the callback was a delivery through the callback proxy, that the proof's eventId and keyId recompute from the origin log, that the release used that proof, that the released commitment's id recomputes from the origin key and its recorded sponsor, and that the beneficiary's balance moved by exactly the payout in the release block. Without releaseTx the payout is UNVERIFIED. Anything it cannot confirm is UNVERIFIED, never OK. The REAL/MOCK origin label is derived from the origin log's emitter (a recorded SettlementDesk or SagaDesk, or a configured origin of the watch), never from the caller; an emitter that is not a configured origin of the watch is a FAIL. Set mock=true if the origin was the mock emitter: it can only downgrade the label, and it is a FAIL if it contradicts a recorded live emitter.

| Input | Type | Required | Notes |
|---|---|---|---|
| `originTx` | bytes32 | yes |   |
| `originChain` | "sepolia" \\| "baseSepolia" | yes |   |
| `reactiveTx` | bytes32 | yes |   |
| `destTx` | bytes32 | yes | The callback delivery tx (Proven). |
| `releaseTx` | bytes32 | no | The release tx (Wracklined). Find it with wrackline_find_receipts. |
| `gate` | address | no |   |
| `watch` | address | no |   |
| `mock` | boolean | no |   |

## wrackline_find_receipts

`read` · **Find Wracklined receipts on a gate**

List recent Wracklined receipts (released payouts; each is in a release transaction, not in the callback) on a gate by walking block windows the RPC accepts. Base Sepolia makes about 5 blocks per second and the public RPC allows 200 blocks per query, so guessing a window misses receipts. Optionally filter by commitmentId. The walk is capped at 400 queries (about 4.4 hours of blocks). `complete` is true only if the whole requested range was scanned; otherwise `truncated` says why (window-cap or limit) and `scannedFromBlock` says how far back it actually got. An incomplete scan that found nothing does NOT mean no receipt exists.

| Input | Type | Required | Notes |
|---|---|---|---|
| `gate` | address | no |   |
| `lookbackSeconds` | integer (60–86400) | no |   |
| `limit` | integer (1–100) | no |   |
| `commitmentId` | bytes32 | no |   |

## saga_get

`read` · **Read a saga on the SagaDesk**

Read a saga on Wrackline's SagaDesk (Base Sepolia): status (NONE, OPEN, COMPLETED, RECOVERED, ROLLED_BACK), agent, token, escrowed amount, deadline, and which watched event its end emitted (SagaRecovered or SagaRolledBack; a completed saga emits nothing watched). Identify it by sagaId, or by label and agent.

| Input | Type | Required | Notes |
|---|---|---|---|
| `desk` | address | no |   |
| `sagaId` | bytes32 | no |   |
| `label` | string (1–31 chars) | no |   |
| `agent` | address | no |   |

## settlement_get_obligation

`read` · **Read an obligation on the SettlementDesk**

Read whether an obligation on Wrackline's SettlementDesk (Ethereum Sepolia) is settled, and when. Identify it by obligationId, or by label, debtor and creditor (and token, default TestUSD): the id binds all four, so only that debtor, paying that creditor in that token, can settle it.

| Input | Type | Required | Notes |
|---|---|---|---|
| `desk` | address | no |   |
| `obligationId` | bytes32 | no |   |
| `label` | string (1–31 chars) | no |   |
| `debtor` | address | no |   |
| `creditor` | address | no |   |
| `token` | address | no |   |

## testusd_prepare_mint

`prepare` · **Prepare an unsigned TestUSD mint (the faucet)**

Build the UNSIGNED faucet transaction: TestUSD.mint(to, amount) on Ethereum Sepolia or Base Sepolia. TestUSD (tUSD, 6 decimals) is a test token with no value; anyone may mint up to 10,000 tUSD (10000000000 base units) per call. Settlements pay in it on Sepolia; payouts, guarded vaults and clearing use it on Base Sepolia. The sender pays gas.

| Input | Type | Required | Notes |
|---|---|---|---|
| `chain` | "sepolia" \\| "baseSepolia" | yes | Where to mint: sepolia (to settle obligations) or baseSepolia (payouts, sagas, vaults, clearing). |
| `to` | address | yes |   |
| `amount` | decimal string (≤ 20 digits) | yes | Base units (6 decimals), 1 to 10000000000. |
| `token` | address | no |   |

## settlement_prepare_settle

`prepare` · **Prepare an unsigned settlement (approve + settle)**

Build the two UNSIGNED transactions a debtor sends on Ethereum Sepolia to settle an obligation on Wrackline's SettlementDesk: approve the desk for the amount, then settle(label, creditor, token, amount). The settle emits SettlementExecuted under obligationId = obligationIdOf(debtor, creditor, token, label), which releases any Wrackline payout committed to that id on Base Sepolia (after the watch's callback lands, someone sends the release). Sign both from `debtor`: a different sender settles a different obligation. Each obligation settles once. The debtor needs the tUSD on Sepolia (testusd_prepare_mint) and a little Sepolia ETH.

| Input | Type | Required | Notes |
|---|---|---|---|
| `desk` | address | no |   |
| `debtor` | address | yes | The account that will sign and send both transactions. |
| `label` | string (1–31 chars) | yes |   |
| `creditor` | address | yes |   |
| `amount` | decimal string (≤ 39 digits) | yes | Base units of the token (TestUSD: 6 decimals). |
| `token` | address | no | Default: TestUSD on Sepolia. |

## saga_prepare_open

`prepare` · **Prepare an unsigned saga open (approve + open)**

Build the two UNSIGNED transactions an agent sends on Base Sepolia to open a saga on Wrackline's SagaDesk: approve the desk, then open(label, token, amount, timeout), which escrows the job's funds. sagaId = sagaIdOf(agent, label). Commit payouts to the saga (wrackline_prepare_commit with originContract = the desk and key = sagaId) BEFORE it ends. It ends with saga_prepare_end. Sign both from `agent`.

| Input | Type | Required | Notes |
|---|---|---|---|
| `desk` | address | no |   |
| `agent` | address | yes | The account that will sign and send both transactions. |
| `label` | string (1–31 chars) | yes |   |
| `amount` | decimal string (≤ 39 digits) | yes | Base units of the token (TestUSD: 6 decimals). |
| `timeoutSeconds` | decimal string (≤ 20 digits) | yes | 1 to 2592000 (30 days). After it anyone may roll the saga back. |
| `token` | address | no | Default: TestUSD on Base Sepolia. |

## saga_prepare_end

`prepare` · **Prepare an unsigned saga end (complete, recover or roll back)**

Build the UNSIGNED transaction that ends an open saga on the SagaDesk (Base Sepolia). outcome 'recover' emits SagaRecovered and 'rollback' emits SagaRolledBack: both are watched, and each releases the Wrackline payouts committed to the saga for any outcome or for that outcome only. 'complete' pays the escrow to `recipient` and emits SagaCompleted, which is NOT watched and releases nothing. The agent sends it; after the deadline anyone may roll back. Identify the saga by sagaId, or by label and agent.

| Input | Type | Required | Notes |
|---|---|---|---|
| `desk` | address | no |   |
| `sagaId` | bytes32 | no |   |
| `label` | string (1–31 chars) | no |   |
| `agent` | address | no |   |
| `outcome` | "complete" \\| "recover" \\| "rollback" | yes |   |
| `reason` | string (0–256 chars) | no | Recorded in the event (recover and rollback). At most 256 bytes. |
| `recipient` | address | no | Required for complete: who receives the escrow. |

## wrackline_simulate_transaction

`read` · **Simulate a transaction before anyone signs it**

Run a prepared transaction as `from` against the chain's current state WITHOUT sending it. Returns whether it would succeed, a gas estimate, the sender's nonce, and, on failure, the revert decoded to its name and arguments (for example ReclaimLocked(1796330859) or NotSponsor). Only contracts and functions in this stack are allowed. Simulating is not a way around that policy. Use it on the output of a prepare tool, then have the user sign.

| Input | Type | Required | Notes |
|---|---|---|---|
| `chain` | "sepolia" \\| "baseSepolia" \\| "lasna" | yes |   |
| `from` | address | yes |   |
| `to` | address | yes |   |
| `data` | hex bytes | yes |   |
| `value` | decimal string (≤ 78 digits) | no |   |

## wrackline_get_transaction

`read` · **Status of a transaction**

Return whether a transaction is success, reverted, pending or not-found on a chain. Use it after sending, and never treat pending or not-found as success.

| Input | Type | Required | Notes |
|---|---|---|---|
| `chain` | "sepolia" \\| "baseSepolia" \\| "lasna" | yes |   |
| `hash` | bytes32 | yes |   |

## wrackline_send_signed_transaction

`write` · **Broadcast a transaction YOU already signed**

WRITE. Broadcast a transaction the caller has already signed with their own wallet. This holds no key and signs nothing. It is available only if the operator enabled writes, and it refuses anything that is not a signed, chain-id-protected call to an allowlisted function of an allowlisted contract in this stack (no transfers, no mint, no contract creation, no plain value sends). The sender pays their own gas. Idempotent: sending the same bytes twice returns the same hash. A returned status of pending is not success. Read the transaction afterwards. The signed bytes name their own chain, so there is no chain argument to get wrong.

> **Write tool.** Hidden unless the operator sets `WRACKLINE_ENABLE_WRITE=1`. It broadcasts only bytes the caller already signed, to allowlisted contracts and functions. A mined transaction cannot be undone.

| Input | Type | Required | Notes |
|---|---|---|---|
| `signedTransaction` | hex bytes | yes |   |
| `waitSeconds` | integer (0–60) | no |   |

## wrackline_monitor

`read` · **Monitor every component (silent-failure board)**

Check every deployed component at once: the Wrackline watches and gates, the decision breaker, the automatic-detection breaker, and the clearing engine. Each reports a status (ok, info, warning, critical, or unknown if its reads failed), a one-line headline and key metrics. Every reactive contract here goes silent with no error when it owes REACT, so this is the check that something is still listening. 'unknown' is never healthy.

No inputs.

## breaker_diagnose

`read` · **Diagnose a circuit breaker**

Check a breaker watch on Lasna (kind 'decision' for a guardian-triggered breaker, 'detection' for the automatic detector) and every receiver it freezes. Flags an unfunded or indebted watch (a trip that would never freeze), a PAUSED watch, destinations not set, a receiver that trusts a different watch, a pending guardian handover, a latched detector, and a frozen GLOBAL scope. For the recorded decision breaker it also returns the controller's owner and pendingOwner; for the recorded detection breaker, the demo MetricEmitter's OWNER, the ONLY account whose emitWithdrawal is accepted (any other sender reverts NotOwner). Defaults to the live decision breaker.

| Input | Type | Required | Notes |
|---|---|---|---|
| `kind` | "decision" \\| "detection" | no |   |
| `watch` | address | no |   |

## breaker_get_scope

`read` · **Is a scope frozen?**

Read a scope on a breaker receiver: frozen or not (a scope also reads frozen when GLOBAL is frozen), who froze it and in which origin transaction, and any pending unfreeze with whether the chain's clock has passed it. Defaults to the live decision breaker's scope. Pass breaker:'detection' for the detector's.

| Input | Type | Required | Notes |
|---|---|---|---|
| `breaker` | "decision" \\| "detection" | no |   |
| `receiver` | address | no |   |
| `scope` | bytes32 | no |   |
| `label` | string (1–64 chars) | no |   |

## breaker_get_vault

`read` · **Read a guarded vault**

Read a Guardable vault: frozen or not, its scope and breaker, and an account's credited balance. Deposits stay open while frozen; withdrawals revert.

| Input | Type | Required | Notes |
|---|---|---|---|
| `breaker` | "decision" \\| "detection" | no |   |
| `vault` | address | no |   |
| `account` | address | no |   |

## playground_get

`read` · **Read the public playground breaker**

Read the PUBLIC playground breaker, a separate stack anyone can use to try a freeze: whether its scope is frozen and since when, whether an unfreeze is pending and when it can run, when the next trip is allowed (300 s cooldown), how many trips it has had, and optionally an account's balance in its vault. `next` says what a visitor can do now: trip, cooling-down, request-unfreeze, wait-for-timelock or unfreeze. Times are the chains' clocks (nowBase, nowSepolia).

| Input | Type | Required | Notes |
|---|---|---|---|
| `account` | address | no |   |

## playground_prepare_trip

`prepare` · **Prepare an unsigned playground trip**

Build the UNSIGNED trip of the PUBLIC playground breaker (Sepolia). Anyone may send it, at most once per 300 s. Reactive Network carries it to Base Sepolia within seconds and freezes the playground vault only: never another scope, never GLOBAL. Anyone may unfreeze it afterwards with playground_prepare_unfreeze (request, then execute after 600 s).

| Input | Type | Required | Notes |
|---|---|---|---|
| `reason` | string (1–120 chars) | yes |   |

## playground_prepare_unfreeze

`prepare` · **Prepare an unsigned playground unfreeze step**

Build one UNSIGNED unfreeze step of the PUBLIC playground breaker (Base Sepolia). `request` starts the receiver's 600 s timelock; `execute` lifts the freeze once it has run. Anyone may send either. Check playground_get first: `next` must be request-unfreeze or unfreeze.

| Input | Type | Required | Notes |
|---|---|---|---|
| `step` | "request" \\| "execute" | yes |   |

## breaker_prepare_trip

`prepare` · **Prepare an unsigned breaker trip (the decision)**

Build the UNSIGNED trip transaction for the guardian controller on Sepolia. Once delivered it freezes the scope on every destination chain. There is NO remote undo: unfreezing is local to each chain, guardian-only and timelocked. The GLOBAL scope (0x00..00) freezes every guarded contract. Confirm intent with the user before they sign.

| Input | Type | Required | Notes |
|---|---|---|---|
| `controller` | address | no |   |
| `scope` | bytes32 | no |   |
| `label` | string (1–64 chars) | no |   |
| `reason` | string (1–200 chars) | yes |   |

## breaker_prepare_unfreeze

`prepare` · **Prepare an unsigned local unfreeze step**

Build the UNSIGNED unfreeze step on a receiver: 'request' starts the timelock, 'execute' lifts the freeze once the chain's clock passes it, 'cancel' abandons a pending one. Local guardian only, this chain only.

| Input | Type | Required | Notes |
|---|---|---|---|
| `step` | "request" \\| "execute" \\| "cancel" | yes |   |
| `breaker` | "decision" \\| "detection" | no |   |
| `receiver` | address | no |   |
| `scope` | bytes32 | no |   |

## breaker_prepare_rearm

`prepare` · **Prepare an unsigned detector re-arm**

Build the UNSIGNED re-arm for a latched detector on Lasna. After a trip the detector will not trip again until re-armed, so a persistent condition cannot loop. Owner only. Handle the alert first.

| Input | Type | Required | Notes |
|---|---|---|---|
| `watch` | address | no |   |

## breaker_prepare_handover

`prepare` · **Prepare an unsigned two-step owner or guardian handover**

Build one UNSIGNED step of a two-step handover. role 'owner' is the guardian controller's ownership on Sepolia (propose = transferOwnership(next) from the current owner; accept = acceptOwnership() from the proposed owner, which also revokes the previous owner's guardian role and makes the new owner a guardian). role 'guardian' is a breaker receiver's local guardian on Base Sepolia (propose = setGuardian(next) from the current guardian; accept = acceptGuardian() from the proposed guardian). Nothing changes until the accept step is mined. The relay broadcasts only the accept steps: the current holder signs and sends the propose step from their own wallet.

| Input | Type | Required | Notes |
|---|---|---|---|
| `role` | "owner" \\| "guardian" | yes |   |
| `step` | "propose" \\| "accept" | yes |   |
| `next` | address | no | Required for propose: the incoming owner or guardian. |
| `breaker` | "decision" \\| "detection" | no | Which receiver for role 'guardian'. Default decision. |
| `controller` | address | no |   |
| `receiver` | address | no |   |

## clearing_diagnose

`read` · **Diagnose the clearing engine**

Check the clearing engine on Lasna: funding (an indebted engine means a closed epoch never clears, silently), and that the engine, ledger and settlement vault are bound to each other.

| Input | Type | Required | Notes |
|---|---|---|---|
| `engine` | address | no |   |

## clearing_get_epoch

`read` · **Read a clearing epoch end to end**

Read one epoch: its obligations from the ledger, the expected netting (gross, net per participant, the payments, the amount moved, and whether the ledger or engine limits refuse it), the engine's progress (close seen, obligations seen, cleared, FAILED), the ledger's limits and the open epoch's participant count, and the vault's view (settled, unwound, closedAt, unwindableAt, unwindable now, the lockers, and per participant the FREE balance and the amount LOCKED in this epoch). A failed epoch moves nothing and returns every lock; an unwindable one can be unwound by anyone (clearing_prepare_unwind). Defaults to the ledger's current epoch. Single token, single chain. If `obligationsComplete` is false the netting preview is partial; `obligationsScan.truncated` says whether the log walk hit its window cap.

| Input | Type | Required | Notes |
|---|---|---|---|
| `epoch` | decimal string (≤ 78 digits) | no |   |
| `lookbackSeconds` | integer (60–86400) | no |   |

## clearing_preview

`read` · **Preview netting for a set of obligations (offline)**

Compute the multilateral netting the engine would run, for obligations you supply, without touching a chain. Returns gross, each participant's net, the minimal payments (at most n-1) and the amount moved, plus `ok` and `reason`: whether the ledger would refuse the obligations (more than maxObligations, an amount below minAmount) or the engine would FAIL the epoch (more than 32 obligations, more than maxParticipants, an amount outside 1..2^128-1, a zero or self party). A failed epoch moves nothing. Pass the ledger's limits (clearing_get_epoch returns them); without them only the engine's fixed limits are checked.

| Input | Type | Required | Notes |
|---|---|---|---|
| `obligations` | array of object | yes |   |
| `maxParticipants` | integer (2–16) | no |   |
| `maxObligations` | integer (1–32) | no |   |
| `minAmount` | decimal string (≤ 78 digits) | no |   |

## clearing_prepare_register

`prepare` · **Prepare an unsigned obligation registration**

Build the UNSIGNED registration of an obligation the SENDER (`debtor`) owes to `creditor`, in the ledger's current epoch. The sender is always the debtor: nobody can register a debt in someone else's name. Registering LOCKS the amount from the debtor's FREE balance in the settlement vault until the epoch settles or is unwound, so the debtor must DEPOSIT FIRST. With `debtor`, every ledger check is read from the chain (vault bound, minimum amount, epoch full, participant cap, free balance) and, if the free balance is short, the result starts with approve + deposit of the difference. Without `debtor` only the register step is returned and the balance is NOT checked. Amount in the token's units (6 decimals for the demo token).

| Input | Type | Required | Notes |
|---|---|---|---|
| `creditor` | address | yes |   |
| `amount` | decimal string (≤ 39 digits) | yes |   |
| `debtor` | address | no | The account that will sign (the debtor). Enables the balance and limit checks. |
| `ledger` | address | no |   |

## clearing_prepare_close

`prepare` · **Prepare an unsigned epoch close**

Build the UNSIGNED close of the current epoch. The clearer may close at any time; anyone may close an epoch that has been open for the vault's SETTLEMENT_TIMEOUT (the ledger's openClosableAt). The engine nets the epoch once it has seen every obligation, then the vault moves only the net (one settlement callback per epoch, even a balanced one). Check clearing_diagnose first: an unfunded engine means the epoch never clears and its collateral stays locked until someone unwinds it.

| Input | Type | Required | Notes |
|---|---|---|---|
| `ledger` | address | no |   |

## clearing_prepare_deposit

`prepare` · **Prepare unsigned settlement-vault deposit or withdrawal**

Build UNSIGNED transactions to deposit collateral into the settlement vault (approve + deposit) or withdraw FREE balance. Deposit BEFORE registering an obligation: registering locks the amount from the free balance. Locked collateral is not withdrawable until its epoch settles or is unwound.

| Input | Type | Required | Notes |
|---|---|---|---|
| `action` | "deposit" \\| "withdraw" | yes |   |
| `amount` | decimal string (≤ 78 digits) | yes |   |
| `vault` | address | no |   |
| `token` | address | no |   |

## clearing_prepare_unwind

`prepare` · **Prepare an unsigned unwind of an unsettled epoch**

Build the UNSIGNED unwind of a closed epoch whose settlement did not land by its deadline (closedAt + the vault's SETTLEMENT_TIMEOUT). Anyone may send it. It returns every participant's locked collateral to their free balance WITHOUT netting, and a settlement callback that arrives later is ignored. The result includes the epoch's state read from the vault (`status.unwindable` false means it would revert now: NotClosed, AlreadyFinal or TooEarly).

| Input | Type | Required | Notes |
|---|---|---|---|
| `epoch` | decimal string (≤ 78 digits) | yes |   |
| `vault` | address | no |   |

## wrackline_prepare_commit

`prepare` · **Prepare an unsigned commit (approve + commit)**

Build the two UNSIGNED transactions that fund a commitment: approve the token, then commit. You sign and send them with your own wallet, from `sponsor`: the returned commitmentId is bound to the sponsor and the required outcome, so a different sender creates a different commitment. COMMIT BEFORE THE ORIGIN EVENT: a proof recorded before the commit can never release it. `requiredTopic0` limits which origin event may release it (for a saga, 'sagaRecovered' so a rolled-back saga cannot pay). `amount` is the payout in the TOKEN's units, never the origin's reported amount. `reclaimAfter` is unix seconds and must be at least the chain's time plus the gate's minimum reclaim delay (at least 600 s). After the origin event's callback lands, someone must RELEASE it (wrackline_prepare_release).

| Input | Type | Required | Notes |
|---|---|---|---|
| `gate` | address | no |   |
| `originChainId` | integer (0–9007199254740991) | yes |   |
| `originContract` | address | yes |   |
| `key` | bytes32 | yes |   |
| `sponsor` | address | yes | The account that will sign and send the commit. |
| `beneficiary` | address | yes |   |
| `token` | address | no | Default: TestUSD (6 decimals) on Base Sepolia. |
| `amount` | decimal string (≤ 39 digits) | yes |   |
| `minOriginAmount` | decimal string (≤ 39 digits) | no |   |
| `reclaimAfter` | decimal string (≤ 20 digits) | yes |   |
| `requiredTopic0` | "any" \\| "sagaRecovered" \\| "sagaRolledBack" \\| "settlementExecuted" or bytes32 | no | Only this origin event releases the commitment: 'any' (default, any watched event for the key), 'sagaRecovered', 'sagaRolledBack', 'settlementExecuted', or a raw 32-byte topic0. |

## wrackline_prepare_release

`prepare` · **Prepare an unsigned release (auto-finds the proof)**

Build the UNSIGNED release(commitmentId, eventId) that pays a funded commitment's beneficiary against the gate's recorded proof of the origin event. Anyone may send it; it can only pay the recorded beneficiary. Without `eventId` it first asks the gate (`releasingProofOf`, one read); if the gate names no proof it searches the gate's Proven events for the commitment's key (and required outcome), walking back up to `lookbackSeconds` (default 6 h) or from `fromBlock`, and picks a proof recorded AFTER the commit with an origin amount at least the commitment's minimum. The result carries the commitment, the proof, `check` (the gate's own checks, run offline: NotFunded, NotProven, WrongKey, WrongOutcome, ProvenBeforeCommit, BelowMinimum) and `search` (where the scan stopped; an incomplete scan that found nothing does NOT mean there is no proof). No transaction is returned when the check fails. Once a releasing proof is on the gate the sponsor can no longer reclaim the commitment (ReleasableByProof); until the proof lands, the sponsor can reclaim it from reclaimAfter.

| Input | Type | Required | Notes |
|---|---|---|---|
| `gate` | address | no |   |
| `commitmentId` | bytes32 | yes |   |
| `eventId` | bytes32 | no |   |
| `lookbackSeconds` | integer (60–86400) | no |   |
| `fromBlock` | decimal string (≤ 20 digits) | no |   |

## wrackline_prepare_reclaim

`prepare` · **Prepare an unsigned reclaim**

Build the UNSIGNED reclaim transaction for a commitment. The only recovery when no origin event comes. Sponsor only, only while Funded, only at or after reclaimAfter by the chain's clock, and only while no proof recorded on the gate would release it (otherwise the gate reverts ReleasableByProof(commitmentId, eventId): release it instead). Simulate before signing.

| Input | Type | Required | Notes |
|---|---|---|---|
| `gate` | address | no |   |
| `commitmentId` | bytes32 | yes |   |

## wrackline_prepare_claim

`prepare` · **Prepare an unsigned claim of escrowed payout**

Build the UNSIGNED claim transaction for a payout that could not be sent directly and was credited to escrow. Beneficiary only.

| Input | Type | Required | Notes |
|---|---|---|---|
| `gate` | address | no |   |
| `token` | address | no |   |

## wrackline_prepare_fund_watch

`prepare` · **Prepare an unsigned REACT deposit for a watch**

Build the UNSIGNED depositTo transaction that funds a watch on Reactive Lasna. It repays any debt first and credits the rest to reserves. It fixes delivery of NEW events only. Missed events are not replayed. valueWei is in REACT wei (1 REACT = 1000000000000000000).

| Input | Type | Required | Notes |
|---|---|---|---|
| `watch` | address | no |   |
| `valueWei` | decimal string (≤ 78 digits) | yes |   |

## wrackline_prepare_fund_gate

`prepare` · **Prepare an unsigned ETH deposit for a gate**

Build the UNSIGNED depositTo transaction that funds a gate at the Base Sepolia callback proxy. The gate pays for every callback in ETH, and a gate in debt receives no callbacks with no error. valueWei is in wei.

| Input | Type | Required | Notes |
|---|---|---|---|
| `gate` | address | no |   |
| `valueWei` | decimal string (≤ 78 digits) | yes |   |
