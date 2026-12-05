---
title: HTTP API
kicker: Build
description: "@wrackline/api: the same operations over HTTP, with an OpenAPI 3.0 document. Loopback, closed CORS and no writes by default; the one write route broadcasts only what the caller signed."
sources: docs/DEVELOPERS.md, packages/api/README.md, packages/api/openapi.json
---

{{api.operations}} operations, each the same as an MCP tool where one exists, validated by the same strict schemas. The
OpenAPI document ([`packages/api/openapi.json`](src:packages/api/openapi.json)) is generated from the route table the
server uses. Every route: [API routes](page:reference/api-routes).

## Run it {#run}

```bash
npx -y https://raw.githubusercontent.com/Jaydearcadian/Wrackline/v0.1.0/releases/v0.1.0/wrackline-api-0.1.0.tgz      # http://127.0.0.1:8787
```

From a clone of the repository: `npm install && npm run build`, then `node packages/api/dist/cli.js`.

```bash
curl -s "http://127.0.0.1:8787/v1/monitor" | jq '.result.overall'
curl -s "http://127.0.0.1:8787/v1/watch/diagnose" | jq '.result | {healthy, findings: [.findings[] | {severity, code}]}'
curl -s -X POST http://127.0.0.1:8787/v1/prepare/fund-watch \
  -H 'content-type: application/json' -d '{"valueWei":"1000000000000000000"}'
```

Embed it with `createApp(options)` (a Hono app) or `startServer(options)`, which applies the server limits below.

## Hosts, CORS and exposure {#hosts}

- **Loopback by default.** To expose it, set `HOST=0.0.0.0`, list your hostname in `WRACKLINE_ALLOWED_HOSTS`, and put it
  behind your own proxy. There is no authentication.
- **Host allowlist.** Only Host headers in `WRACKLINE_ALLOWED_HOSTS` are served (`403 host_not_allowed`). The default is
  `localhost`, `127.0.0.1` and `[::1]` on any port, which stops DNS rebinding against a local server.
- **CORS is closed.** `WRACKLINE_CORS_ORIGINS=https://app.example` opens it for listed origins. `*` together with writes
  is refused at startup unless `WRACKLINE_ALLOW_WILDCARD_CORS_WITH_WRITES=1`. A POST with an `Origin` that is neither a
  listed origin nor the server's own is `403 origin_not_allowed`, even without a preflight.

## Read budget and rate limits {#budget}

- Reads and prepares spend a per-client token bucket: **120 units, refilled at 2 per second**
  (`WRACKLINE_READ_BUDGET`, `WRACKLINE_READ_REFILL_PER_SECOND`; `WRACKLINE_READ_BUDGET=off` disables it).
- Most routes cost 1. Routes that fan out cost more: `/v1/clearing/epoch` 25, `/v1/receipts` 20, `/v1/monitor` 10,
  `/v1/runs/verify` 5, `/v1/breaker/diagnose` 4, `/v1/watch/diagnose` and `/v1/clearing/diagnose` 3, `/v1/watch` and
  simulate 2. `WRACKLINE_READ_COSTS=tool=cost,...` overrides them.
- A spent budget is `429 rate_limited` with `Retry-After`. Writes have their own limit: 10 per minute per client.
- The client key is the connection's address. `X-Forwarded-For` is ignored unless `WRACKLINE_TRUST_PROXY=1`; then the key
  is the entry `WRACKLINE_TRUSTED_HOPS` (default 1) from the right. IPv6 clients are keyed by their /64.

## Writes: broadcast only {#writes}

`POST /v1/transactions/send` is **off** unless the operator sets `WRACKLINE_ENABLE_WRITE=1` (`403 writes_disabled`).
When on, it broadcasts a transaction the caller already signed, under the same relay policy as the SDK: allowlisted
contracts and functions only, the signed bytes naming their own chain. The sender pays their own gas.

```bash
# Start the server with WRACKLINE_ENABLE_WRITE=1. Sign locally, then send the bytes:
RAW=$(cast mktx $TOKEN 'approve(address,uint256)' $GATE 0 --account myaccount --rpc-url $RPC --chain 84532)
curl -s -X POST http://127.0.0.1:8787/v1/transactions/send \
  -H 'content-type: application/json' -d "{\"signedTransaction\":\"$RAW\",\"waitSeconds\":20}"
```

That is how Run F was sent: an `approve(gate, 0)` that moves nothing, signed with `cast mktx` (which never sends),
broadcast through the shipped binary, mined, and resent idempotently. A plain 1 wei ETH send signed by the same key was
refused before the node. [Run F](page:evidence/pre-audit#run-f).

## Responses and errors {#errors}

- Every `200` is `{ "result": …, "limits": […] }`. Every error is `{ "error": { "code", "message" }, "limits": […] }`.
- **Unknown fields are rejected**, not ignored, so a smuggled `rpcUrl` or `privateKey` is a `400`.

| Status | When |
|---|---|
| `400` | Caller error, including an integer out of range for its ABI type. At most 10 validation issues, plus `issuesTruncated` |
| `403` | `writes_disabled`, `host_not_allowed` or `origin_not_allowed` |
| `413` | Body over 20 KiB |
| `415` | A content type other than `application/json` (an optional `charset=utf-8` is allowed) |
| `429` | Write rate limit or spent read budget, with `Retry-After` |
| `502` | A chain call failed. `reason` is a stable class (`upstream_http`, `upstream_timeout`, `contract_reverted`, …) |
| `504` | `deadline_exceeded`: the request's deadline passed |

A revert reason from a contract is returned only under `error.untrusted`, labelled as untrusted data. No response ever
contains the RPC URL, the request body or a stack trace. Responses carry `Cache-Control: no-store` and
`X-Wrackline-Network: testnet`. Every error code: [Errors](page:reference/errors#api).

## Deadlines and server limits {#deadlines}

- 15 s per request, except the routes that walk block windows: `/v1/clearing/epoch` 90 s, `/v1/receipts` 60 s,
  `/v1/monitor` and `/v1/runs/verify` 30 s. `WRACKLINE_REQUEST_TIMEOUT_MS` sets one value for every route. When the
  deadline passes or the client disconnects, the request's RPC calls are abandoned.
- A send waits for its receipt at most `WRACKLINE_MAX_WAIT_SECONDS` (default 10), then returns `pending`: poll
  `GET /v1/transaction`.
- `headersTimeout` 10 s, `requestTimeout` 30 s, `keepAliveTimeout` 5 s, headers at most 16 KiB,
  `WRACKLINE_MAX_CONNECTIONS` default 512. SIGTERM and SIGINT drain in-flight requests for up to 10 s.
- One JSON log line per request on stderr (`WRACKLINE_LOG=0` turns it off). Never the RPC URL, a key, the query string,
  a body or on-chain text.

`WRACKLINE_DEPLOYMENTS_FILE`, `WRACKLINE_TARGET_POLICY` and `WRACKLINE_EXTRA_TARGETS` work as for the
[MCP server](page:build/mcp#run).
