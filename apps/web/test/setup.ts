import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import { RETRY } from "../src/config";

// The board's one retry after a failed read waits 2.5 s in the app (public RPCs rate-limit); tests do not wait.
RETRY.delayMs = 0;

// Offline tests never reach the network. (The Coinbase Smart Wallet SDK, when the real wallet list is rendered, asks
// for the page's own URL to read its Cross-Origin-Opener-Policy; here that fails at once.) Live tests keep fetch.
if (!process.env.WRACKLINE_LIVE) vi.stubGlobal("fetch", async (u: unknown) => { throw new Error(`no network in tests (${String(u)})`); });

afterEach(() => cleanup());
