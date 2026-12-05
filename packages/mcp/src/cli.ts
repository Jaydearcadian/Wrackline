#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createWracklineServer, writesEnabled } from "./server.js";
import { toolContextFromEnv } from "./env.js";
import { logEntry, loggerFromEnv } from "./log.js";

// stdio transport: stdout carries the protocol, so all diagnostics (and the structured log) go to stderr.
const logger = loggerFromEnv();
const ctx = toolContextFromEnv();
const toolTimeoutMs = process.env.WRACKLINE_TOOL_TIMEOUT_MS ? Number(process.env.WRACKLINE_TOOL_TIMEOUT_MS) : 120_000;
if (!Number.isInteger(toolTimeoutMs) || toolTimeoutMs < 1000) throw new Error("WRACKLINE_TOOL_TIMEOUT_MS must be an integer of at least 1000");
const server = createWracklineServer({ ...ctx, logger, toolTimeoutMs });
await server.connect(new StdioServerTransport());
logger(logEntry("info", "startup", { service: "wrackline-mcp", transport: "stdio", writes: writesEnabled(), targetPolicy: ctx.targetPolicy, customDeployment: !!ctx.deployments }));
console.error(`wrackline-mcp ready (no keys, nothing signed here, writes ${writesEnabled() ? "ENABLED: broadcasts caller-signed allowlisted transactions only" : "disabled"}). Testnet, unaudited.`);
