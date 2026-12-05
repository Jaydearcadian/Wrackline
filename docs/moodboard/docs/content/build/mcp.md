---
title: MCP server
kicker: Build
description: "@wrackline/mcp: read, prepare and simulate tools for any MCP client over stdio. One write tool, hidden unless the operator turns writes on."
sources: docs/DEVELOPERS.md, packages/mcp/README.md, packages/mcp/src/tools.ts
---

The server exposes {{mcp.readPrepare}} tools ({{mcp.read}} read, {{mcp.prepare}} prepare), annotated `readOnlyHint: true`
and `destructiveHint: false`. One more, the write tool, is **not even listed** unless the operator sets
`WRACKLINE_ENABLE_WRITE=1`; it is annotated `readOnlyHint: false`, `destructiveHint: true`, so a client that asks for
confirmation will. Nothing holds a key and nothing signs.

## Run it {#run}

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

## What the tools do {#tools}

Start any health question with `wrackline_monitor`. Every tool, with its inputs: [MCP tools](page:reference/mcp-tools).

### Read {#read}

<!-- gen:tool-table read -->

### Prepare (unsigned) {#prepare}

<!-- gen:tool-table prepare -->

### Write (off by default) {#write}

<!-- gen:tool-table write -->

## How to write through it {#flow}

Always in this order: a `prepare_*` tool, then `wrackline_simulate_transaction`, then the user signs in their own wallet,
then `wrackline_send_signed_transaction` (if enabled), then `wrackline_get_transaction`. `pending` and `not-found` are
not success. The send tool applies the same relay policy as the SDK: signed, chain-id-protected calls to allowlisted
functions of this stack's contracts only.

Every prepared transaction carries `target: { known, label, relayAllowed, spender?, warnings }`. When the contract, or the
spender of an approval, is not in the deployment, `known` is false and the description starts with `WARNING:`. The
server instructions tell the agent to say so before the user signs.

## Inputs, results, errors {#io}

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

The [agent skill](page:build/agent-skill) teaches an agent which tool to use when.
