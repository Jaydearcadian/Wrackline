# API routes

> All 42 operations of @wrackline/api, from its OpenAPI document.

Generated from [`packages/api/openapi.json`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/api/openapi.json) at [`623e692`](https://github.com/Jaydearcadian/Wrackline/tree/623e692ad4aafb62aadfead41bb7ac7e9f67974a) (devtools-webapp, 2026-12-05).

42 operations, OpenAPI 3.0.3, `Wrackline API` 0.1.0. Default server: `http://127.0.0.1:8787` (Default local bind). Every `200` is `{ "result": …, "limits": […] }`; every error is `{ "error": { "code", "message" }, "limits": […] }`.

| Route | Operation | Read cost |
|---|---|---|
| [`GET /v1/deployments`](#get-v1-deployments) | `wrackline_get_deployments` | 1 |
| [`GET /v1/watch/diagnose`](#get-v1-watch-diagnose) | `wrackline_diagnose_watch` | 3 |
| [`GET /v1/watch`](#get-v1-watch) | `wrackline_get_watch_state` | 2 |
| [`GET /v1/gate`](#get-v1-gate) | `wrackline_get_gate_state` | 1 |
| [`GET /v1/commitment`](#get-v1-commitment) | `wrackline_get_commitment` | 1 |
| [`GET /v1/receipts`](#get-v1-receipts) | `wrackline_find_receipts` | 20 |
| [`POST /v1/runs/verify`](#post-v1-runs-verify) | `wrackline_verify_run` | 5 |
| [`GET /v1/origins/saga`](#get-v1-origins-saga) | `saga_get` | 1 |
| [`GET /v1/origins/obligation`](#get-v1-origins-obligation) | `settlement_get_obligation` | 1 |
| [`POST /v1/origins/prepare/settle`](#post-v1-origins-prepare-settle) | `settlement_prepare_settle` | 1 |
| [`POST /v1/origins/prepare/saga-open`](#post-v1-origins-prepare-saga-open) | `saga_prepare_open` | 1 |
| [`POST /v1/origins/prepare/saga-end`](#post-v1-origins-prepare-saga-end) | `saga_prepare_end` | 1 |
| [`POST /v1/testusd/prepare/mint`](#post-v1-testusd-prepare-mint) | `testusd_prepare_mint` | 1 |
| [`POST /v1/transactions/simulate`](#post-v1-transactions-simulate) | `wrackline_simulate_transaction` | 2 |
| [`GET /v1/transaction`](#get-v1-transaction) | `wrackline_get_transaction` | 1 |
| [`POST /v1/transactions/send`](#post-v1-transactions-send) | `wrackline_send_signed_transaction` |   |
| [`GET /v1/monitor`](#get-v1-monitor) | `wrackline_monitor` | 10 |
| [`GET /v1/breaker/diagnose`](#get-v1-breaker-diagnose) | `breaker_diagnose` | 4 |
| [`GET /v1/breaker/scope`](#get-v1-breaker-scope) | `breaker_get_scope` | 1 |
| [`GET /v1/breaker/vault`](#get-v1-breaker-vault) | `breaker_get_vault` | 1 |
| [`GET /v1/playground`](#get-v1-playground) | `playground_get` | 1 |
| [`POST /v1/playground/prepare/trip`](#post-v1-playground-prepare-trip) | `playground_prepare_trip` | 1 |
| [`POST /v1/playground/prepare/unfreeze`](#post-v1-playground-prepare-unfreeze) | `playground_prepare_unfreeze` | 1 |
| [`POST /v1/breaker/prepare/trip`](#post-v1-breaker-prepare-trip) | `breaker_prepare_trip` | 1 |
| [`POST /v1/breaker/prepare/unfreeze`](#post-v1-breaker-prepare-unfreeze) | `breaker_prepare_unfreeze` | 1 |
| [`POST /v1/breaker/prepare/rearm`](#post-v1-breaker-prepare-rearm) | `breaker_prepare_rearm` | 1 |
| [`POST /v1/breaker/prepare/handover`](#post-v1-breaker-prepare-handover) | `breaker_prepare_handover` | 1 |
| [`GET /v1/clearing/diagnose`](#get-v1-clearing-diagnose) | `clearing_diagnose` | 4 |
| [`GET /v1/clearing/epoch`](#get-v1-clearing-epoch) | `clearing_get_epoch` | 25 |
| [`POST /v1/clearing/preview`](#post-v1-clearing-preview) | `clearing_preview` | 1 |
| [`POST /v1/clearing/prepare/register`](#post-v1-clearing-prepare-register) | `clearing_prepare_register` | 2 |
| [`POST /v1/clearing/prepare/close`](#post-v1-clearing-prepare-close) | `clearing_prepare_close` | 1 |
| [`POST /v1/clearing/prepare/deposit`](#post-v1-clearing-prepare-deposit) | `clearing_prepare_deposit` | 1 |
| [`POST /v1/clearing/prepare/unwind`](#post-v1-clearing-prepare-unwind) | `clearing_prepare_unwind` | 1 |
| [`POST /v1/prepare/commit`](#post-v1-prepare-commit) | `wrackline_prepare_commit` | 1 |
| [`POST /v1/prepare/release`](#post-v1-prepare-release) | `wrackline_prepare_release` | 20 |
| [`POST /v1/prepare/reclaim`](#post-v1-prepare-reclaim) | `wrackline_prepare_reclaim` | 1 |
| [`POST /v1/prepare/claim`](#post-v1-prepare-claim) | `wrackline_prepare_claim` | 1 |
| [`POST /v1/prepare/fund-watch`](#post-v1-prepare-fund-watch) | `wrackline_prepare_fund_watch` | 1 |
| [`POST /v1/prepare/fund-gate`](#post-v1-prepare-fund-gate) | `wrackline_prepare_fund_gate` | 1 |
| [`GET /healthz`](#get-healthz) | `healthz` |   |
| [`GET /v1/limits`](#get-v1-limits) | `limits` |   |

## GET /v1/deployments

**Live testnet deployments and infrastructure addresses**. Operation `wrackline_get_deployments`, tag `read`, the same as the MCP tool [`wrackline_get_deployments`](mcp-tools.md#wrackline_get_deployments).

Return the addresses of the live testnet deployments (Wrackline watch and gate, the SettlementDesk and SagaDesk origins, TestUSD, the Reactive infrastructure). All testnet, unaudited. The origins are Wrackline's own demo contracts, deployed and driven by the same operator, so they are not independent.

Kind: **read**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default.

No inputs.

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## GET /v1/watch/diagnose

**Silent-failure detector for a watch (and optionally its gate)**. Operation `wrackline_diagnose_watch`, tag `read`, the same as the MCP tool [`wrackline_diagnose_watch`](mcp-tools.md#wrackline_diagnose_watch).

Check whether a Wrackline watch on Reactive Lasna can still receive events. A watch that owes money stops receiving events with NO error anywhere. Observed live: a watch with no REACT still received its first event, then went into debt and lost every later one, and funding afterwards did not replay what was missed. Pass the gate to also cross-check the watch/gate binding and the gate's own debt. Defaults to the live watch and gate.

Kind: **read**. This route never signs or sends a transaction and never holds a key. It costs 3 unit(s) of the client's read budget by default.

| Input | Type | Required | Notes |
|---|---|---|---|
| `watch` | address | no | Watch address on Lasna. Default: the live watch. |
| `gate` | address | no | Gate address on Base Sepolia. Default: the live gate when the watch is the live watch. |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## GET /v1/watch

**Raw watch state**. Operation `wrackline_get_watch_state`, tag `read`, the same as the MCP tool [`wrackline_get_watch_state`](mcp-tools.md#wrackline_get_watch_state).

Read a watch's counters (seen, requested, skipped*), active flag, bound gate, configured origins, REACT balance, reserves and debt.

Kind: **read**. This route never signs or sends a transaction and never holds a key. It costs 2 unit(s) of the client's read budget by default.

| Input | Type | Required | Notes |
|---|---|---|---|
| `watch` | address | no |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## GET /v1/gate

**Raw gate state**. Operation `wrackline_get_gate_state`, tag `read`, the same as the MCP tool [`wrackline_get_gate_state`](mcp-tools.md#wrackline_get_gate_state).

Read a gate's trusted callback sender, service provider, minimum reclaim delay, released count, ETH balance and its debt at the callback proxy.

Kind: **read**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default.

| Input | Type | Required | Notes |
|---|---|---|---|
| `gate` | address | no |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## GET /v1/commitment

**Read a commitment**. Operation `wrackline_get_commitment`, tag `read`, the same as the MCP tool [`wrackline_get_commitment`](mcp-tools.md#wrackline_get_commitment).

Read one commitment on a gate. Identify it by `commitmentId`, or by (originChainId, originContract, key, sponsor, requiredTopic0) where key is the origin event's topic1 (a SettlementDesk obligation id or a SagaDesk saga id) and sponsor is the account that sent commit: commitment ids are bound to their sponsor and required outcome. `origin`, `label` and `party` (the debtor or agent) derive the key the way the desk does; a settlement key also needs `creditor` (and `token`, default TestUSD on Sepolia), because the obligation id binds both. Returns its status (None, Funded, Released, Reclaimed), amounts, keyId, createdSeq, required outcome, and whether it is reclaimable by the CHAIN's clock.

Kind: **read**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default.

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

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## GET /v1/receipts

**Find Wracklined receipts on a gate**. Operation `wrackline_find_receipts`, tag `read`, the same as the MCP tool [`wrackline_find_receipts`](mcp-tools.md#wrackline_find_receipts).

List recent Wracklined receipts (released payouts; each is in a release transaction, not in the callback) on a gate by walking block windows the RPC accepts. Base Sepolia makes about 5 blocks per second and the public RPC allows 200 blocks per query, so guessing a window misses receipts. Optionally filter by commitmentId. The walk is capped at 400 queries (about 4.4 hours of blocks). `complete` is true only if the whole requested range was scanned; otherwise `truncated` says why (window-cap or limit) and `scannedFromBlock` says how far back it actually got. An incomplete scan that found nothing does NOT mean no receipt exists.

Kind: **read**. This route never signs or sends a transaction and never holds a key. It costs 20 unit(s) of the client's read budget by default.

| Input | Type | Required | Notes |
|---|---|---|---|
| `gate` | address | no |   |
| `lookbackSeconds` | integer (60–86400) | no |   |
| `limit` | integer (1–100) | no |   |
| `commitmentId` | bytes32 | no |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## POST /v1/runs/verify

**Verify an end-to-end run from chain state**. Operation `wrackline_verify_run`, tag `read`, the same as the MCP tool [`wrackline_verify_run`](mcp-tools.md#wrackline_verify_run).

Read one end-to-end run back from the chains: origin tx, the watch's reactive tx on Lasna, the CALLBACK tx on Base Sepolia (`destTx`, which carries the gate's Proven proof) and the RELEASE tx (`releaseTx`, which carries the Wracklined receipt and pays). Nothing you pass is trusted. Every hop is checked, including that the callback was a delivery through the callback proxy, that the proof's eventId and keyId recompute from the origin log, that the release used that proof, that the released commitment's id recomputes from the origin key and its recorded sponsor, and that the beneficiary's balance moved by exactly the payout in the release block. Without releaseTx the payout is UNVERIFIED. Anything it cannot confirm is UNVERIFIED, never OK. The REAL/MOCK origin label is derived from the origin log's emitter (a recorded SettlementDesk or SagaDesk, or a configured origin of the watch), never from the caller; an emitter that is not a configured origin of the watch is a FAIL. Set mock=true if the origin was the mock emitter: it can only downgrade the label, and it is a FAIL if it contradicts a recorded live emitter.

Kind: **read**. This route never signs or sends a transaction and never holds a key. It costs 5 unit(s) of the client's read budget by default.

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

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `415` | Content-Type must be application/json. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## GET /v1/origins/saga

**Read a saga on the SagaDesk (Base Sepolia)**. Operation `saga_get`, tag `read`, the same as the MCP tool [`saga_get`](mcp-tools.md#saga_get).

Read a saga on Wrackline's SagaDesk (Base Sepolia): status (NONE, OPEN, COMPLETED, RECOVERED, ROLLED_BACK), agent, token, escrowed amount, deadline, and which watched event its end emitted (SagaRecovered or SagaRolledBack; a completed saga emits nothing watched). Identify it by sagaId, or by label and agent.

Kind: **read**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default.

| Input | Type | Required | Notes |
|---|---|---|---|
| `desk` | address | no |   |
| `sagaId` | bytes32 | no |   |
| `label` | string (1–31 chars) | no |   |
| `agent` | address | no |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## GET /v1/origins/obligation

**Read an obligation on the SettlementDesk (Ethereum Sepolia)**. Operation `settlement_get_obligation`, tag `read`, the same as the MCP tool [`settlement_get_obligation`](mcp-tools.md#settlement_get_obligation).

Read whether an obligation on Wrackline's SettlementDesk (Ethereum Sepolia) is settled, and when. Identify it by obligationId, or by label, debtor and creditor (and token, default TestUSD): the id binds all four, so only that debtor, paying that creditor in that token, can settle it.

Kind: **read**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default.

| Input | Type | Required | Notes |
|---|---|---|---|
| `desk` | address | no |   |
| `obligationId` | bytes32 | no |   |
| `label` | string (1–31 chars) | no |   |
| `debtor` | address | no |   |
| `creditor` | address | no |   |
| `token` | address | no |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## POST /v1/origins/prepare/settle

**Prepare unsigned approve + settle on the SettlementDesk (sender is the debtor)**. Operation `settlement_prepare_settle`, tag `prepare (unsigned transactions)`, the same as the MCP tool [`settlement_prepare_settle`](mcp-tools.md#settlement_prepare_settle).

Build the two UNSIGNED transactions a debtor sends on Ethereum Sepolia to settle an obligation on Wrackline's SettlementDesk: approve the desk for the amount, then settle(label, creditor, token, amount). The settle emits SettlementExecuted under obligationId = obligationIdOf(debtor, creditor, token, label), which releases any Wrackline payout committed to that id on Base Sepolia (after the watch's callback lands, someone sends the release). Sign both from `debtor`: a different sender settles a different obligation. Each obligation settles once. The debtor needs the tUSD on Sepolia (testusd_prepare_mint) and a little Sepolia ETH.

Kind: **prepare**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default. Each returned transaction carries `target` (is the contract, and any approval spender, a known deployment); an unknown one gets a WARNING first in its description.

| Input | Type | Required | Notes |
|---|---|---|---|
| `desk` | address | no |   |
| `debtor` | address | yes | The account that will sign and send both transactions. |
| `label` | string (1–31 chars) | yes |   |
| `creditor` | address | yes |   |
| `amount` | decimal string (≤ 39 digits) | yes | Base units of the token (TestUSD: 6 decimals). |
| `token` | address | no | Default: TestUSD on Sepolia. |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `415` | Content-Type must be application/json. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## POST /v1/origins/prepare/saga-open

**Prepare unsigned approve + open on the SagaDesk (sender is the agent)**. Operation `saga_prepare_open`, tag `prepare (unsigned transactions)`, the same as the MCP tool [`saga_prepare_open`](mcp-tools.md#saga_prepare_open).

Build the two UNSIGNED transactions an agent sends on Base Sepolia to open a saga on Wrackline's SagaDesk: approve the desk, then open(label, token, amount, timeout), which escrows the job's funds. sagaId = sagaIdOf(agent, label). Commit payouts to the saga (wrackline_prepare_commit with originContract = the desk and key = sagaId) BEFORE it ends. It ends with saga_prepare_end. Sign both from `agent`.

Kind: **prepare**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default. Each returned transaction carries `target` (is the contract, and any approval spender, a known deployment); an unknown one gets a WARNING first in its description.

| Input | Type | Required | Notes |
|---|---|---|---|
| `desk` | address | no |   |
| `agent` | address | yes | The account that will sign and send both transactions. |
| `label` | string (1–31 chars) | yes |   |
| `amount` | decimal string (≤ 39 digits) | yes | Base units of the token (TestUSD: 6 decimals). |
| `timeoutSeconds` | decimal string (≤ 20 digits) | yes | 1 to 2592000 (30 days). After it anyone may roll the saga back. |
| `token` | address | no | Default: TestUSD on Base Sepolia. |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `415` | Content-Type must be application/json. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## POST /v1/origins/prepare/saga-end

**Prepare an unsigned saga end: complete, recover or roll back**. Operation `saga_prepare_end`, tag `prepare (unsigned transactions)`, the same as the MCP tool [`saga_prepare_end`](mcp-tools.md#saga_prepare_end).

Build the UNSIGNED transaction that ends an open saga on the SagaDesk (Base Sepolia). outcome 'recover' emits SagaRecovered and 'rollback' emits SagaRolledBack: both are watched, and each releases the Wrackline payouts committed to the saga for any outcome or for that outcome only. 'complete' pays the escrow to `recipient` and emits SagaCompleted, which is NOT watched and releases nothing. The agent sends it; after the deadline anyone may roll back. Identify the saga by sagaId, or by label and agent.

Kind: **prepare**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default. Each returned transaction carries `target` (is the contract, and any approval spender, a known deployment); an unknown one gets a WARNING first in its description.

| Input | Type | Required | Notes |
|---|---|---|---|
| `desk` | address | no |   |
| `sagaId` | bytes32 | no |   |
| `label` | string (1–31 chars) | no |   |
| `agent` | address | no |   |
| `outcome` | "complete" \\| "recover" \\| "rollback" | yes |   |
| `reason` | string (0–256 chars) | no | Recorded in the event (recover and rollback). At most 256 bytes. |
| `recipient` | address | no | Required for complete: who receives the escrow. |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `415` | Content-Type must be application/json. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## POST /v1/testusd/prepare/mint

**Prepare an unsigned TestUSD mint (the faucet, up to 10,000 tUSD per call)**. Operation `testusd_prepare_mint`, tag `prepare (unsigned transactions)`, the same as the MCP tool [`testusd_prepare_mint`](mcp-tools.md#testusd_prepare_mint).

Build the UNSIGNED faucet transaction: TestUSD.mint(to, amount) on Ethereum Sepolia or Base Sepolia. TestUSD (tUSD, 6 decimals) is a test token with no value; anyone may mint up to 10,000 tUSD (10000000000 base units) per call. Settlements pay in it on Sepolia; payouts, guarded vaults and clearing use it on Base Sepolia. The sender pays gas.

Kind: **prepare**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default. Each returned transaction carries `target` (is the contract, and any approval spender, a known deployment); an unknown one gets a WARNING first in its description.

| Input | Type | Required | Notes |
|---|---|---|---|
| `chain` | "sepolia" \\| "baseSepolia" | yes | Where to mint: sepolia (to settle obligations) or baseSepolia (payouts, sagas, vaults, clearing). |
| `to` | address | yes |   |
| `amount` | decimal string (≤ 20 digits) | yes | Base units (6 decimals), 1 to 10000000000. |
| `token` | address | no |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `415` | Content-Type must be application/json. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## POST /v1/transactions/simulate

**Simulate a transaction before anyone signs it (decoded revert, gas, nonce)**. Operation `wrackline_simulate_transaction`, tag `read`, the same as the MCP tool [`wrackline_simulate_transaction`](mcp-tools.md#wrackline_simulate_transaction).

Run a prepared transaction as `from` against the chain's current state WITHOUT sending it. Returns whether it would succeed, a gas estimate, the sender's nonce, and, on failure, the revert decoded to its name and arguments (for example ReclaimLocked(1796330859) or NotSponsor). Only contracts and functions in this stack are allowed. Simulating is not a way around that policy. Use it on the output of a prepare tool, then have the user sign.

Kind: **read**. This route never signs or sends a transaction and never holds a key. It costs 2 unit(s) of the client's read budget by default.

| Input | Type | Required | Notes |
|---|---|---|---|
| `chain` | "sepolia" \\| "baseSepolia" \\| "lasna" | yes |   |
| `from` | address | yes |   |
| `to` | address | yes |   |
| `data` | hex bytes | yes |   |
| `value` | decimal string (≤ 78 digits) | no |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `415` | Content-Type must be application/json. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## GET /v1/transaction

**Status of a transaction: success, reverted, pending or not-found**. Operation `wrackline_get_transaction`, tag `read`, the same as the MCP tool [`wrackline_get_transaction`](mcp-tools.md#wrackline_get_transaction).

Return whether a transaction is success, reverted, pending or not-found on a chain. Use it after sending, and never treat pending or not-found as success.

Kind: **read**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default.

| Input | Type | Required | Notes |
|---|---|---|---|
| `chain` | "sepolia" \\| "baseSepolia" \\| "lasna" | yes |   |
| `hash` | bytes32 | yes |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## POST /v1/transactions/send

**WRITE: broadcast a transaction you already signed (off unless the operator enables it)**. Operation `wrackline_send_signed_transaction`, tag `write (broadcast a transaction you signed)`, the same as the MCP tool [`wrackline_send_signed_transaction`](mcp-tools.md#wrackline_send_signed_transaction).

WRITE. Broadcast a transaction the caller has already signed with their own wallet. This holds no key and signs nothing. It is available only if the operator enabled writes, and it refuses anything that is not a signed, chain-id-protected call to an allowlisted function of an allowlisted contract in this stack (no transfers, no mint, no contract creation, no plain value sends). The sender pays their own gas. Idempotent: sending the same bytes twice returns the same hash. A returned status of pending is not success. Read the transaction afterwards. The signed bytes name their own chain, so there is no chain argument to get wrong.

Kind: **write**. This route never signs and holds no key. It broadcasts only a transaction YOU already signed, only if the operator enabled writes (otherwise 403 `writes_disabled`), and only for allowlisted functions of allowlisted contracts. It is rate-limited per client (429).

| Input | Type | Required | Notes |
|---|---|---|---|
| `signedTransaction` | hex bytes | yes |   |
| `waitSeconds` | integer (0–60) | no |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | writes_disabled (writes are off on this server), host_not_allowed or origin_not_allowed. |
| `413` | Body too large. |
| `415` | Content-Type must be application/json. |
| `429` | rate_limited: too many writes from this client. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## GET /v1/monitor

**Health of every component at once (the monitoring board's data)**. Operation `wrackline_monitor`, tag `read`, the same as the MCP tool [`wrackline_monitor`](mcp-tools.md#wrackline_monitor).

Check every deployed component at once: the Wrackline watches and gates, the decision breaker, the automatic-detection breaker, and the clearing engine. Each reports a status (ok, info, warning, critical, or unknown if its reads failed), a one-line headline and key metrics. Every reactive contract here goes silent with no error when it owes REACT, so this is the check that something is still listening. 'unknown' is never healthy.

Kind: **read**. This route never signs or sends a transaction and never holds a key. It costs 10 unit(s) of the client's read budget by default.

No inputs.

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## GET /v1/breaker/diagnose

**Diagnose a circuit breaker (decision or detection) and its receivers**. Operation `breaker_diagnose`, tag `read`, the same as the MCP tool [`breaker_diagnose`](mcp-tools.md#breaker_diagnose).

Check a breaker watch on Lasna (kind 'decision' for a guardian-triggered breaker, 'detection' for the automatic detector) and every receiver it freezes. Flags an unfunded or indebted watch (a trip that would never freeze), a PAUSED watch, destinations not set, a receiver that trusts a different watch, a pending guardian handover, a latched detector, and a frozen GLOBAL scope. For the recorded decision breaker it also returns the controller's owner and pendingOwner; for the recorded detection breaker, the demo MetricEmitter's OWNER, the ONLY account whose emitWithdrawal is accepted (any other sender reverts NotOwner). Defaults to the live decision breaker.

Kind: **read**. This route never signs or sends a transaction and never holds a key. It costs 4 unit(s) of the client's read budget by default.

| Input | Type | Required | Notes |
|---|---|---|---|
| `kind` | "decision" \\| "detection" | no |   |
| `watch` | address | no |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## GET /v1/breaker/scope

**Is a scope frozen, by whom, and is an unfreeze pending**. Operation `breaker_get_scope`, tag `read`, the same as the MCP tool [`breaker_get_scope`](mcp-tools.md#breaker_get_scope).

Read a scope on a breaker receiver: frozen or not (a scope also reads frozen when GLOBAL is frozen), who froze it and in which origin transaction, and any pending unfreeze with whether the chain's clock has passed it. Defaults to the live decision breaker's scope. Pass breaker:'detection' for the detector's.

Kind: **read**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default.

| Input | Type | Required | Notes |
|---|---|---|---|
| `breaker` | "decision" \\| "detection" | no |   |
| `receiver` | address | no |   |
| `scope` | bytes32 | no |   |
| `label` | string (1–64 chars) | no |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## GET /v1/breaker/vault

**Read a guarded vault**. Operation `breaker_get_vault`, tag `read`, the same as the MCP tool [`breaker_get_vault`](mcp-tools.md#breaker_get_vault).

Read a Guardable vault: frozen or not, its scope and breaker, and an account's credited balance. Deposits stay open while frozen; withdrawals revert.

Kind: **read**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default.

| Input | Type | Required | Notes |
|---|---|---|---|
| `breaker` | "decision" \\| "detection" | no |   |
| `vault` | address | no |   |
| `account` | address | no |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## GET /v1/playground

**Read the public playground breaker: frozen, timers, what a visitor can do next**. Operation `playground_get`, tag `read`, the same as the MCP tool [`playground_get`](mcp-tools.md#playground_get).

Read the PUBLIC playground breaker, a separate stack anyone can use to try a freeze: whether its scope is frozen and since when, whether an unfreeze is pending and when it can run, when the next trip is allowed (300 s cooldown), how many trips it has had, and optionally an account's balance in its vault. `next` says what a visitor can do now: trip, cooling-down, request-unfreeze, wait-for-timelock or unfreeze. Times are the chains' clocks (nowBase, nowSepolia).

Kind: **read**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default.

| Input | Type | Required | Notes |
|---|---|---|---|
| `account` | address | no |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## POST /v1/playground/prepare/trip

**Prepare an unsigned trip of the public playground breaker (anyone, 300 s cooldown)**. Operation `playground_prepare_trip`, tag `prepare (unsigned transactions)`, the same as the MCP tool [`playground_prepare_trip`](mcp-tools.md#playground_prepare_trip).

Build the UNSIGNED trip of the PUBLIC playground breaker (Sepolia). Anyone may send it, at most once per 300 s. Reactive Network carries it to Base Sepolia within seconds and freezes the playground vault only: never another scope, never GLOBAL. Anyone may unfreeze it afterwards with playground_prepare_unfreeze (request, then execute after 600 s).

Kind: **prepare**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default. Each returned transaction carries `target` (is the contract, and any approval spender, a known deployment); an unknown one gets a WARNING first in its description.

| Input | Type | Required | Notes |
|---|---|---|---|
| `reason` | string (1–120 chars) | yes |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `415` | Content-Type must be application/json. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## POST /v1/playground/prepare/unfreeze

**Prepare an unsigned playground unfreeze step: request, or execute after the timelock**. Operation `playground_prepare_unfreeze`, tag `prepare (unsigned transactions)`, the same as the MCP tool [`playground_prepare_unfreeze`](mcp-tools.md#playground_prepare_unfreeze).

Build one UNSIGNED unfreeze step of the PUBLIC playground breaker (Base Sepolia). `request` starts the receiver's 600 s timelock; `execute` lifts the freeze once it has run. Anyone may send either. Check playground_get first: `next` must be request-unfreeze or unfreeze.

Kind: **prepare**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default. Each returned transaction carries `target` (is the contract, and any approval spender, a known deployment); an unknown one gets a WARNING first in its description.

| Input | Type | Required | Notes |
|---|---|---|---|
| `step` | "request" \\| "execute" | yes |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `415` | Content-Type must be application/json. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## POST /v1/breaker/prepare/trip

**Prepare an unsigned breaker trip (no remote undo)**. Operation `breaker_prepare_trip`, tag `prepare (unsigned transactions)`, the same as the MCP tool [`breaker_prepare_trip`](mcp-tools.md#breaker_prepare_trip).

Build the UNSIGNED trip transaction for the guardian controller on Sepolia. Once delivered it freezes the scope on every destination chain. There is NO remote undo: unfreezing is local to each chain, guardian-only and timelocked. The GLOBAL scope (0x00..00) freezes every guarded contract. Confirm intent with the user before they sign.

Kind: **prepare**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default. Each returned transaction carries `target` (is the contract, and any approval spender, a known deployment); an unknown one gets a WARNING first in its description.

| Input | Type | Required | Notes |
|---|---|---|---|
| `controller` | address | no |   |
| `scope` | bytes32 | no |   |
| `label` | string (1–64 chars) | no |   |
| `reason` | string (1–200 chars) | yes |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `415` | Content-Type must be application/json. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## POST /v1/breaker/prepare/unfreeze

**Prepare an unsigned local unfreeze step**. Operation `breaker_prepare_unfreeze`, tag `prepare (unsigned transactions)`, the same as the MCP tool [`breaker_prepare_unfreeze`](mcp-tools.md#breaker_prepare_unfreeze).

Build the UNSIGNED unfreeze step on a receiver: 'request' starts the timelock, 'execute' lifts the freeze once the chain's clock passes it, 'cancel' abandons a pending one. Local guardian only, this chain only.

Kind: **prepare**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default. Each returned transaction carries `target` (is the contract, and any approval spender, a known deployment); an unknown one gets a WARNING first in its description.

| Input | Type | Required | Notes |
|---|---|---|---|
| `step` | "request" \\| "execute" \\| "cancel" | yes |   |
| `breaker` | "decision" \\| "detection" | no |   |
| `receiver` | address | no |   |
| `scope` | bytes32 | no |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `415` | Content-Type must be application/json. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## POST /v1/breaker/prepare/rearm

**Prepare an unsigned detector re-arm**. Operation `breaker_prepare_rearm`, tag `prepare (unsigned transactions)`, the same as the MCP tool [`breaker_prepare_rearm`](mcp-tools.md#breaker_prepare_rearm).

Build the UNSIGNED re-arm for a latched detector on Lasna. After a trip the detector will not trip again until re-armed, so a persistent condition cannot loop. Owner only. Handle the alert first.

Kind: **prepare**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default. Each returned transaction carries `target` (is the contract, and any approval spender, a known deployment); an unknown one gets a WARNING first in its description.

| Input | Type | Required | Notes |
|---|---|---|---|
| `watch` | address | no |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `415` | Content-Type must be application/json. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## POST /v1/breaker/prepare/handover

**Prepare one unsigned step (propose or accept) of a two-step owner or guardian handover**. Operation `breaker_prepare_handover`, tag `prepare (unsigned transactions)`, the same as the MCP tool [`breaker_prepare_handover`](mcp-tools.md#breaker_prepare_handover).

Build one UNSIGNED step of a two-step handover. role 'owner' is the guardian controller's ownership on Sepolia (propose = transferOwnership(next) from the current owner; accept = acceptOwnership() from the proposed owner, which also revokes the previous owner's guardian role and makes the new owner a guardian). role 'guardian' is a breaker receiver's local guardian on Base Sepolia (propose = setGuardian(next) from the current guardian; accept = acceptGuardian() from the proposed guardian). Nothing changes until the accept step is mined. The relay broadcasts only the accept steps: the current holder signs and sends the propose step from their own wallet.

Kind: **prepare**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default. Each returned transaction carries `target` (is the contract, and any approval spender, a known deployment); an unknown one gets a WARNING first in its description.

| Input | Type | Required | Notes |
|---|---|---|---|
| `role` | "owner" \\| "guardian" | yes |   |
| `step` | "propose" \\| "accept" | yes |   |
| `next` | address | no | Required for propose: the incoming owner or guardian. |
| `breaker` | "decision" \\| "detection" | no | Which receiver for role 'guardian'. Default decision. |
| `controller` | address | no |   |
| `receiver` | address | no |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `415` | Content-Type must be application/json. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## GET /v1/clearing/diagnose

**Diagnose the clearing engine and its bindings**. Operation `clearing_diagnose`, tag `read`, the same as the MCP tool [`clearing_diagnose`](mcp-tools.md#clearing_diagnose).

Check the clearing engine on Lasna: funding (an indebted engine means a closed epoch never clears, silently), and that the engine, ledger and settlement vault are bound to each other.

Kind: **read**. This route never signs or sends a transaction and never holds a key. It costs 4 unit(s) of the client's read budget by default.

| Input | Type | Required | Notes |
|---|---|---|---|
| `engine` | address | no |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## GET /v1/clearing/epoch

**Read a clearing epoch: obligations, expected netting, engine progress, settlement**. Operation `clearing_get_epoch`, tag `read`, the same as the MCP tool [`clearing_get_epoch`](mcp-tools.md#clearing_get_epoch).

Read one epoch: its obligations from the ledger, the expected netting (gross, net per participant, the payments, the amount moved, and whether the ledger or engine limits refuse it), the engine's progress (close seen, obligations seen, cleared, FAILED), the ledger's limits and the open epoch's participant count, and the vault's view (settled, unwound, closedAt, unwindableAt, unwindable now, the lockers, and per participant the FREE balance and the amount LOCKED in this epoch). A failed epoch moves nothing and returns every lock; an unwindable one can be unwound by anyone (clearing_prepare_unwind). Defaults to the ledger's current epoch. Single token, single chain. If `obligationsComplete` is false the netting preview is partial; `obligationsScan.truncated` says whether the log walk hit its window cap.

Kind: **read**. This route never signs or sends a transaction and never holds a key. It costs 25 unit(s) of the client's read budget by default.

| Input | Type | Required | Notes |
|---|---|---|---|
| `epoch` | decimal string (≤ 78 digits) | no |   |
| `lookbackSeconds` | integer (60–86400) | no |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## POST /v1/clearing/preview

**Preview multilateral netting for supplied obligations (offline)**. Operation `clearing_preview`, tag `read`, the same as the MCP tool [`clearing_preview`](mcp-tools.md#clearing_preview).

Compute the multilateral netting the engine would run, for obligations you supply, without touching a chain. Returns gross, each participant's net, the minimal payments (at most n-1) and the amount moved, plus `ok` and `reason`: whether the ledger would refuse the obligations (more than maxObligations, an amount below minAmount) or the engine would FAIL the epoch (more than 32 obligations, more than maxParticipants, an amount outside 1..2^128-1, a zero or self party). A failed epoch moves nothing. Pass the ledger's limits (clearing_get_epoch returns them); without them only the engine's fixed limits are checked.

Kind: **read**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default.

| Input | Type | Required | Notes |
|---|---|---|---|
| `obligations` | array of object | yes |   |
| `maxParticipants` | integer (2–16) | no |   |
| `maxObligations` | integer (1–32) | no |   |
| `minAmount` | decimal string (≤ 78 digits) | no |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `415` | Content-Type must be application/json. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## POST /v1/clearing/prepare/register

**Prepare an unsigned obligation registration (sender is the debtor; deposits first if the free balance is short)**. Operation `clearing_prepare_register`, tag `prepare (unsigned transactions)`, the same as the MCP tool [`clearing_prepare_register`](mcp-tools.md#clearing_prepare_register).

Build the UNSIGNED registration of an obligation the SENDER (`debtor`) owes to `creditor`, in the ledger's current epoch. The sender is always the debtor: nobody can register a debt in someone else's name. Registering LOCKS the amount from the debtor's FREE balance in the settlement vault until the epoch settles or is unwound, so the debtor must DEPOSIT FIRST. With `debtor`, every ledger check is read from the chain (vault bound, minimum amount, epoch full, participant cap, free balance) and, if the free balance is short, the result starts with approve + deposit of the difference. Without `debtor` only the register step is returned and the balance is NOT checked. Amount in the token's units (6 decimals for the demo token).

Kind: **prepare**. This route never signs or sends a transaction and never holds a key. It costs 2 unit(s) of the client's read budget by default. Each returned transaction carries `target` (is the contract, and any approval spender, a known deployment); an unknown one gets a WARNING first in its description.

| Input | Type | Required | Notes |
|---|---|---|---|
| `creditor` | address | yes |   |
| `amount` | decimal string (≤ 39 digits) | yes |   |
| `debtor` | address | no | The account that will sign (the debtor). Enables the balance and limit checks. |
| `ledger` | address | no |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `415` | Content-Type must be application/json. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## POST /v1/clearing/prepare/close

**Prepare an unsigned epoch close**. Operation `clearing_prepare_close`, tag `prepare (unsigned transactions)`, the same as the MCP tool [`clearing_prepare_close`](mcp-tools.md#clearing_prepare_close).

Build the UNSIGNED close of the current epoch. The clearer may close at any time; anyone may close an epoch that has been open for the vault's SETTLEMENT_TIMEOUT (the ledger's openClosableAt). The engine nets the epoch once it has seen every obligation, then the vault moves only the net (one settlement callback per epoch, even a balanced one). Check clearing_diagnose first: an unfunded engine means the epoch never clears and its collateral stays locked until someone unwinds it.

Kind: **prepare**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default. Each returned transaction carries `target` (is the contract, and any approval spender, a known deployment); an unknown one gets a WARNING first in its description.

| Input | Type | Required | Notes |
|---|---|---|---|
| `ledger` | address | no |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `415` | Content-Type must be application/json. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## POST /v1/clearing/prepare/deposit

**Prepare unsigned settlement deposit or withdrawal**. Operation `clearing_prepare_deposit`, tag `prepare (unsigned transactions)`, the same as the MCP tool [`clearing_prepare_deposit`](mcp-tools.md#clearing_prepare_deposit).

Build UNSIGNED transactions to deposit collateral into the settlement vault (approve + deposit) or withdraw FREE balance. Deposit BEFORE registering an obligation: registering locks the amount from the free balance. Locked collateral is not withdrawable until its epoch settles or is unwound.

Kind: **prepare**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default. Each returned transaction carries `target` (is the contract, and any approval spender, a known deployment); an unknown one gets a WARNING first in its description.

| Input | Type | Required | Notes |
|---|---|---|---|
| `action` | "deposit" \\| "withdraw" | yes |   |
| `amount` | decimal string (≤ 78 digits) | yes |   |
| `vault` | address | no |   |
| `token` | address | no |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `415` | Content-Type must be application/json. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## POST /v1/clearing/prepare/unwind

**Prepare an unsigned unwind of an epoch whose settlement missed its deadline**. Operation `clearing_prepare_unwind`, tag `prepare (unsigned transactions)`, the same as the MCP tool [`clearing_prepare_unwind`](mcp-tools.md#clearing_prepare_unwind).

Build the UNSIGNED unwind of a closed epoch whose settlement did not land by its deadline (closedAt + the vault's SETTLEMENT_TIMEOUT). Anyone may send it. It returns every participant's locked collateral to their free balance WITHOUT netting, and a settlement callback that arrives later is ignored. The result includes the epoch's state read from the vault (`status.unwindable` false means it would revert now: NotClosed, AlreadyFinal or TooEarly).

Kind: **prepare**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default. Each returned transaction carries `target` (is the contract, and any approval spender, a known deployment); an unknown one gets a WARNING first in its description.

| Input | Type | Required | Notes |
|---|---|---|---|
| `epoch` | decimal string (≤ 78 digits) | yes |   |
| `vault` | address | no |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `415` | Content-Type must be application/json. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## POST /v1/prepare/commit

**Prepare unsigned approve + commit transactions (sponsor-bound id, optional required outcome)**. Operation `wrackline_prepare_commit`, tag `prepare (unsigned transactions)`, the same as the MCP tool [`wrackline_prepare_commit`](mcp-tools.md#wrackline_prepare_commit).

Build the two UNSIGNED transactions that fund a commitment: approve the token, then commit. You sign and send them with your own wallet, from `sponsor`: the returned commitmentId is bound to the sponsor and the required outcome, so a different sender creates a different commitment. COMMIT BEFORE THE ORIGIN EVENT: a proof recorded before the commit can never release it. `requiredTopic0` limits which origin event may release it (for a saga, 'sagaRecovered' so a rolled-back saga cannot pay). `amount` is the payout in the TOKEN's units, never the origin's reported amount. `reclaimAfter` is unix seconds and must be at least the chain's time plus the gate's minimum reclaim delay (at least 600 s). After the origin event's callback lands, someone must RELEASE it (wrackline_prepare_release).

Kind: **prepare**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default. Each returned transaction carries `target` (is the contract, and any approval spender, a known deployment); an unknown one gets a WARNING first in its description.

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

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `415` | Content-Type must be application/json. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## POST /v1/prepare/release

**Prepare an unsigned release against the gate's proof (finds the proof if no eventId is given)**. Operation `wrackline_prepare_release`, tag `prepare (unsigned transactions)`, the same as the MCP tool [`wrackline_prepare_release`](mcp-tools.md#wrackline_prepare_release).

Build the UNSIGNED release(commitmentId, eventId) that pays a funded commitment's beneficiary against the gate's recorded proof of the origin event. Anyone may send it; it can only pay the recorded beneficiary. Without `eventId` it first asks the gate (`releasingProofOf`, one read); if the gate names no proof it searches the gate's Proven events for the commitment's key (and required outcome), walking back up to `lookbackSeconds` (default 6 h) or from `fromBlock`, and picks a proof recorded AFTER the commit with an origin amount at least the commitment's minimum. The result carries the commitment, the proof, `check` (the gate's own checks, run offline: NotFunded, NotProven, WrongKey, WrongOutcome, ProvenBeforeCommit, BelowMinimum) and `search` (where the scan stopped; an incomplete scan that found nothing does NOT mean there is no proof). No transaction is returned when the check fails. Once a releasing proof is on the gate the sponsor can no longer reclaim the commitment (ReleasableByProof); until the proof lands, the sponsor can reclaim it from reclaimAfter.

Kind: **prepare**. This route never signs or sends a transaction and never holds a key. It costs 20 unit(s) of the client's read budget by default. Each returned transaction carries `target` (is the contract, and any approval spender, a known deployment); an unknown one gets a WARNING first in its description.

| Input | Type | Required | Notes |
|---|---|---|---|
| `gate` | address | no |   |
| `commitmentId` | bytes32 | yes |   |
| `eventId` | bytes32 | no |   |
| `lookbackSeconds` | integer (60–86400) | no |   |
| `fromBlock` | decimal string (≤ 20 digits) | no |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `415` | Content-Type must be application/json. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## POST /v1/prepare/reclaim

**Prepare an unsigned reclaim**. Operation `wrackline_prepare_reclaim`, tag `prepare (unsigned transactions)`, the same as the MCP tool [`wrackline_prepare_reclaim`](mcp-tools.md#wrackline_prepare_reclaim).

Build the UNSIGNED reclaim transaction for a commitment. The only recovery when no origin event comes. Sponsor only, only while Funded, only at or after reclaimAfter by the chain's clock, and only while no proof recorded on the gate would release it (otherwise the gate reverts ReleasableByProof(commitmentId, eventId): release it instead). Simulate before signing.

Kind: **prepare**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default. Each returned transaction carries `target` (is the contract, and any approval spender, a known deployment); an unknown one gets a WARNING first in its description.

| Input | Type | Required | Notes |
|---|---|---|---|
| `gate` | address | no |   |
| `commitmentId` | bytes32 | yes |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `415` | Content-Type must be application/json. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## POST /v1/prepare/claim

**Prepare an unsigned claim of escrowed payout**. Operation `wrackline_prepare_claim`, tag `prepare (unsigned transactions)`, the same as the MCP tool [`wrackline_prepare_claim`](mcp-tools.md#wrackline_prepare_claim).

Build the UNSIGNED claim transaction for a payout that could not be sent directly and was credited to escrow. Beneficiary only.

Kind: **prepare**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default. Each returned transaction carries `target` (is the contract, and any approval spender, a known deployment); an unknown one gets a WARNING first in its description.

| Input | Type | Required | Notes |
|---|---|---|---|
| `gate` | address | no |   |
| `token` | address | no |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `415` | Content-Type must be application/json. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## POST /v1/prepare/fund-watch

**Prepare an unsigned REACT deposit for a watch**. Operation `wrackline_prepare_fund_watch`, tag `prepare (unsigned transactions)`, the same as the MCP tool [`wrackline_prepare_fund_watch`](mcp-tools.md#wrackline_prepare_fund_watch).

Build the UNSIGNED depositTo transaction that funds a watch on Reactive Lasna. It repays any debt first and credits the rest to reserves. It fixes delivery of NEW events only. Missed events are not replayed. valueWei is in REACT wei (1 REACT = 1000000000000000000).

Kind: **prepare**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default. Each returned transaction carries `target` (is the contract, and any approval spender, a known deployment); an unknown one gets a WARNING first in its description.

| Input | Type | Required | Notes |
|---|---|---|---|
| `watch` | address | no |   |
| `valueWei` | decimal string (≤ 78 digits) | yes |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `415` | Content-Type must be application/json. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## POST /v1/prepare/fund-gate

**Prepare an unsigned ETH deposit for a gate**. Operation `wrackline_prepare_fund_gate`, tag `prepare (unsigned transactions)`, the same as the MCP tool [`wrackline_prepare_fund_gate`](mcp-tools.md#wrackline_prepare_fund_gate).

Build the UNSIGNED depositTo transaction that funds a gate at the Base Sepolia callback proxy. The gate pays for every callback in ETH, and a gate in debt receives no callbacks with no error. valueWei is in wei.

Kind: **prepare**. This route never signs or sends a transaction and never holds a key. It costs 1 unit(s) of the client's read budget by default. Each returned transaction carries `target` (is the contract, and any approval spender, a known deployment); an unknown one gets a WARNING first in its description.

| Input | Type | Required | Notes |
|---|---|---|---|
| `gate` | address | no |   |
| `valueWei` | decimal string (≤ 78 digits) | yes |   |

| Status | Meaning |
|---|---|
| `200` | Result plus the limits every consumer must repeat. |
| `400` | Invalid input. |
| `403` | host_not_allowed (the Host header is not in the operator's allowlist) or origin_not_allowed (a cross-origin POST from an origin not listed). |
| `413` | Body too large. |
| `415` | Content-Type must be application/json. |
| `429` | rate_limited: this client's read budget is spent. Heavy routes cost more. |
| `502` | A chain RPC call failed. |
| `504` | deadline_exceeded: the request did not finish within the server's per-request deadline and was stopped. |

## GET /healthz

**Liveness and safety properties**. Operation `healthz`, tag `meta`.

No inputs.

| Status | Meaning |
|---|---|
| `200` | ok |
| `403` | host_not_allowed. |

## GET /v1/limits

**The limits every consumer must repeat**. Operation `limits`, tag `meta`.

No inputs.

| Status | Meaning |
|---|---|
| `200` | limits |
