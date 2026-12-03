#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createWracklineServer } from "./server.js";

// stdio transport: stdout carries the protocol, so all diagnostics go to stderr.
const server = createWracklineServer();
await server.connect(new StdioServerTransport());
console.error("wrackline-mcp ready (read-only, no keys). Testnet, unaudited.");
