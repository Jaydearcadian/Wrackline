#!/usr/bin/env node
import { serve } from "@hono/node-server";
import { createApp } from "./app.js";

const port = Number(process.env.PORT ?? 8787);
// Bind to loopback by default. Exposing it is a deliberate choice: set HOST=0.0.0.0 and put it behind your own proxy.
const hostname = process.env.HOST ?? "127.0.0.1";
const corsOrigins = process.env.WRACKLINE_CORS_ORIGINS?.split(",").map((s) => s.trim()).filter(Boolean);
const app = createApp({ corsOrigins });
serve({ fetch: app.fetch, port, hostname }, (info) => console.error(`wrackline-api listening on http://${info.address}:${info.port} (read-only, no keys, testnet)`));
