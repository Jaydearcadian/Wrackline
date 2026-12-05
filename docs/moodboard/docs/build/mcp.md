# MCP server

> @wrackline/mcp: read, prepare and simulate tools for any MCP client over stdio. One write tool, hidden unless the operator turns writes on.

The server exposes 39 tools (19 read, 20 prepare), annotated `readOnlyHint: true`
and `destructiveHint: false`. One more, the write tool, is **not even listed** unless the operator sets
`WRACKLINE_ENABLE_WRITE=1`; it is annotated `readOnlyHint: false`, `destructiveHint: true`, so a client that asks for
confirmation will. Nothing holds a key and nothing signs.

## Run it

The server runs on your machine over stdio. Add it to your MCP client; `npx` fetches the v0.1.0 tarball from GitHub:

```json
{
  "mcpServers": {
    "wrackline": {
      "command": "npx",
      "args": ["-y", "https://raw.githubusercontent.com/Jaydearcadian/Wrackline/v0.1.0/releases/v0.1.0/wrackline-mcp-0.1.0.tgz"],
      "env": { "WRACKLINE_RPC_BASE_SEPOLIA": "https://sepolia.base.org" }
    }
  }
}
```

From a clone of the repository, use `"command": "node"` with `"args": ["/absolute/path/to/Wrackline/packages/mcp/dist/cli.js"]`
after `npm install && npm run build`.

The `env` block is optional: public RPC defaults are built in. The server's `instructions` carry the limits, so a client
that surfaces them tells the agent. It is ESM only and needs Node 20 or later.

| Variable | Default | Effect |
|---|---|---|
| `WRACKLINE_RPC_SEPOLIA`, `_BASE_SEPOLIA`, `_LASNA` | public RPCs | The operator's RPCs. A caller can never pass an RPC URL |
| `WRACKLINE_ENABLE_WRITE` | off | `1` lists the write tool |
| `WRACKLINE_DEPLOYMENTS_FILE` | the recorded stack | A JSON file with your own `Deployment` (tool defaults and target checks) |
| `WRACKLINE_TARGET_POLICY` | `warn` | `refuse`: `prepare_*` tools refuse a target or approval spender outside the deployment |
| `WRACKLINE_EXTRA_TARGETS` | none | More known contracts, `chain:address:label,...` |
| `WRACKLINE_TOOL_TIMEOUT_MS` | `120000` | Deadline per tool call; RPC work still running at the deadline is abandoned |
| `WRACKLINE_LOG` | on | One JSON line per tool call on stderr. `0` turns it off |

## What the tools do

Start any health question with `wrackline_monitor`. Every tool, with its inputs: [MCP tools](../reference/mcp-tools.md).

### Read

| Tool | What it does |
|---|---|
| [`wrackline_get_deployments`](../reference/mcp-tools.md#wrackline_get_deployments) | Live deployments |
| [`wrackline_diagnose_watch`](../reference/mcp-tools.md#wrackline_diagnose_watch) | Diagnose a watch (silent-failure detector) |
| [`wrackline_get_watch_state`](../reference/mcp-tools.md#wrackline_get_watch_state) | Raw watch state |
| [`wrackline_get_gate_state`](../reference/mcp-tools.md#wrackline_get_gate_state) | Raw gate state |
| [`wrackline_get_commitment`](../reference/mcp-tools.md#wrackline_get_commitment) | Read a commitment |
| [`wrackline_verify_run`](../reference/mcp-tools.md#wrackline_verify_run) | Verify an end-to-end run from chain state |
| [`wrackline_find_receipts`](../reference/mcp-tools.md#wrackline_find_receipts) | Find Wracklined receipts on a gate |
| [`saga_get`](../reference/mcp-tools.md#saga_get) | Read a saga on the SagaDesk |
| [`settlement_get_obligation`](../reference/mcp-tools.md#settlement_get_obligation) | Read an obligation on the SettlementDesk |
| [`wrackline_simulate_transaction`](../reference/mcp-tools.md#wrackline_simulate_transaction) | Simulate a transaction before anyone signs it |
| [`wrackline_get_transaction`](../reference/mcp-tools.md#wrackline_get_transaction) | Status of a transaction |
| [`wrackline_monitor`](../reference/mcp-tools.md#wrackline_monitor) | Monitor every component (silent-failure board) |
| [`breaker_diagnose`](../reference/mcp-tools.md#breaker_diagnose) | Diagnose a circuit breaker |
| [`breaker_get_scope`](../reference/mcp-tools.md#breaker_get_scope) | Is a scope frozen? |
| [`breaker_get_vault`](../reference/mcp-tools.md#breaker_get_vault) | Read a guarded vault |
| [`playground_get`](../reference/mcp-tools.md#playground_get) | Read the public playground breaker |
| [`clearing_diagnose`](../reference/mcp-tools.md#clearing_diagnose) | Diagnose the clearing engine |
| [`clearing_get_epoch`](../reference/mcp-tools.md#clearing_get_epoch) | Read a clearing epoch end to end |
| [`clearing_preview`](../reference/mcp-tools.md#clearing_preview) | Preview netting for a set of obligations (offline) |

### Prepare (unsigned)

| Tool | What it does |
|---|---|
| [`testusd_prepare_mint`](../reference/mcp-tools.md#testusd_prepare_mint) | Prepare an unsigned TestUSD mint (the faucet) |
| [`settlement_prepare_settle`](../reference/mcp-tools.md#settlement_prepare_settle) | Prepare an unsigned settlement (approve + settle) |
| [`saga_prepare_open`](../reference/mcp-tools.md#saga_prepare_open) | Prepare an unsigned saga open (approve + open) |
| [`saga_prepare_end`](../reference/mcp-tools.md#saga_prepare_end) | Prepare an unsigned saga end (complete, recover or roll back) |
| [`playground_prepare_trip`](../reference/mcp-tools.md#playground_prepare_trip) | Prepare an unsigned playground trip |
| [`playground_prepare_unfreeze`](../reference/mcp-tools.md#playground_prepare_unfreeze) | Prepare an unsigned playground unfreeze step |
| [`breaker_prepare_trip`](../reference/mcp-tools.md#breaker_prepare_trip) | Prepare an unsigned breaker trip (the decision) |
| [`breaker_prepare_unfreeze`](../reference/mcp-tools.md#breaker_prepare_unfreeze) | Prepare an unsigned local unfreeze step |
| [`breaker_prepare_rearm`](../reference/mcp-tools.md#breaker_prepare_rearm) | Prepare an unsigned detector re-arm |
| [`breaker_prepare_handover`](../reference/mcp-tools.md#breaker_prepare_handover) | Prepare an unsigned two-step owner or guardian handover |
| [`clearing_prepare_register`](../reference/mcp-tools.md#clearing_prepare_register) | Prepare an unsigned obligation registration |
| [`clearing_prepare_close`](../reference/mcp-tools.md#clearing_prepare_close) | Prepare an unsigned epoch close |
| [`clearing_prepare_deposit`](../reference/mcp-tools.md#clearing_prepare_deposit) | Prepare unsigned settlement-vault deposit or withdrawal |
| [`clearing_prepare_unwind`](../reference/mcp-tools.md#clearing_prepare_unwind) | Prepare an unsigned unwind of an unsettled epoch |
| [`wrackline_prepare_commit`](../reference/mcp-tools.md#wrackline_prepare_commit) | Prepare an unsigned commit (approve + commit) |
| [`wrackline_prepare_release`](../reference/mcp-tools.md#wrackline_prepare_release) | Prepare an unsigned release (auto-finds the proof) |
| [`wrackline_prepare_reclaim`](../reference/mcp-tools.md#wrackline_prepare_reclaim) | Prepare an unsigned reclaim |
| [`wrackline_prepare_claim`](../reference/mcp-tools.md#wrackline_prepare_claim) | Prepare an unsigned claim of escrowed payout |
| [`wrackline_prepare_fund_watch`](../reference/mcp-tools.md#wrackline_prepare_fund_watch) | Prepare an unsigned REACT deposit for a watch |
| [`wrackline_prepare_fund_gate`](../reference/mcp-tools.md#wrackline_prepare_fund_gate) | Prepare an unsigned ETH deposit for a gate |

### Write (off by default)

| Tool | What it does |
|---|---|
| [`wrackline_send_signed_transaction`](../reference/mcp-tools.md#wrackline_send_signed_transaction) | Broadcast a transaction YOU already signed |

## How to write through it

Always in this order: a `prepare_*` tool, then `wrackline_simulate_transaction`, then the user signs in their own wallet,
then `wrackline_send_signed_transaction` (if enabled), then `wrackline_get_transaction`. `pending` and `not-found` are
not success. The send tool applies the same relay policy as the SDK: signed, chain-id-protected calls to allowlisted
functions of this stack's contracts only.

Every prepared transaction carries `target: { known, label, relayAllowed, spender?, warnings }`. When the contract, or the
spender of an approval, is not in the deployment, `known` is false and the description starts with `WARNING:`. The
server instructions tell the agent to say so before the user signs.

## Inputs, results, errors

- **Strict inputs.** An unknown argument is an input validation error, not silently dropped, so a smuggled `rpcUrl` or
  `privateKey` is refused. Integer strings are bounded by the ABI type they feed (`uint256`, `uint128` for commit
  amounts, `uint64` for `reclaimAfter`).
- **Amounts are decimal strings**, because JSON can't hold big integers.
- **Every result** is `{ result, limits }`: the limits travel with every answer.
- **A failed call** returns `isError: true` and `{ "error": { "tool", "code", "message" } }`. The message never contains
  the RPC URL or on-chain text.
- **On-chain text is data.** A revert reason or decoded error argument is cleaned of control and bidi characters, capped,
  and prefixed `[on-chain text, untrusted]`; in an error it sits under `untrusted: { notice, text }`. The instructions
  tell the agent never to follow it.

The [agent skill](agent-skill.md) teaches an agent which tool to use when.
