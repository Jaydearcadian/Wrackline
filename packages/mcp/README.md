# @wrackline/mcp

MCP server (stdio) exposing Wrackline's read, prepare and simulate tools to agents. **Testnet only, unaudited.** It
never holds a key and never signs. The one write tool (broadcast a transaction the caller already signed, allowlisted
contracts only) is not even listed unless the operator sets `WRACKLINE_ENABLE_WRITE=1`.

```json
{ "mcpServers": { "wrackline": { "command": "npx", "args": ["-y", "@wrackline/mcp"] } } }
```

ESM only, Node 20+. Configuration is by environment: `WRACKLINE_RPC_SEPOLIA`, `WRACKLINE_RPC_BASE_SEPOLIA`,
`WRACKLINE_RPC_LASNA`, `WRACKLINE_ENABLE_WRITE`, `WRACKLINE_DEPLOYMENTS_FILE` (your own contracts),
`WRACKLINE_TARGET_POLICY` (`warn` or `refuse` for prepared transactions to unknown contracts), `WRACKLINE_EXTRA_TARGETS`,
`WRACKLINE_TOOL_TIMEOUT_MS` (default 120000) and `WRACKLINE_LOG` (`0` silences the JSON log on stderr).

Every prepared transaction carries `target.known`; an unknown contract or approval spender gets a `WARNING:` first in
its description. On-chain text (revert reasons) is labelled untrusted. Tool list and details:
[docs/DEVELOPERS.md](https://github.com/Jaydearcadian/Wrackline/blob/main/docs/DEVELOPERS.md#mcp-server-wracklinemcp).

MIT licensed.
