#!/usr/bin/env node
import { serve } from "@hono/node-server";
import { createApp } from "./app.js";

const port = Number(process.env.PORT ?? 8787);
// Bind to loopback by default. Exposing it is a deliberate choice: set HOST=0.0.0.0 and put it behind your own proxy.
const hostname = process.env.HOST ?? "127.0.0.1";
const corsOrigins = process.env.WRACKLINE_CORS_ORIGINS?.split(",").map((s) => s.trim()).filter(Boolean);
const trustProxy = process.env.WRACKLINE_TRUST_PROXY === "1";
// With a trusted proxy: how many proxies append to X-Forwarded-For in front of this server. The key is that many entries from the right.
const trustedProxyHops = process.env.WRACKLINE_TRUSTED_HOPS ? Number(process.env.WRACKLINE_TRUSTED_HOPS) : 1;
if (!Number.isInteger(trustedProxyHops) || trustedProxyHops < 1) throw new Error("WRACKLINE_TRUSTED_HOPS must be a positive integer");
const app = createApp({ corsOrigins, trustProxy, trustedProxyHops });
serve({ fetch: app.fetch, port, hostname }, (info) => console.error(`wrackline-api listening on http://${info.address}:${info.port} (no keys, testnet, writes ${process.env.WRACKLINE_ENABLE_WRITE === "1" ? "ENABLED: caller-signed allowlisted transactions only" : "disabled"})`));
