#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createWracklineServer, writesEnabled } from "./server.js";

// stdio transport: stdout carries the protocol, so all diagnostics go to stderr.
const server = createWracklineServer();
await server.connect(new StdioServerTransport());
console.error(`wrackline-mcp ready (no keys, nothing signed here, writes ${writesEnabled() ? "ENABLED: broadcasts caller-signed allowlisted transactions only" : "disabled"}). Testnet, unaudited.`);
