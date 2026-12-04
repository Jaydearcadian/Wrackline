/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { contentSecurityPolicy, looksKeyed, RPC_ENV, rpcUrls } from "./src/lib/rpc";

/**
 * W-09: write the Content-Security-Policy into the built index.html, with `connect-src` generated from the RPC
 * endpoints this build uses (VITE_WRACKLINE_RPC_* overrides, else the public defaults). Build only: the dev server
 * injects inline scripts and a websocket for hot reload, which the policy would block.
 */
function csp(env: Record<string, string>): Plugin {
  return {
    name: "wrackline-csp",
    apply: "build",
    configResolved() {
      const urls = rpcUrls(env);
      for (const [k, name] of Object.entries(RPC_ENV)) {
        if (env[name] && looksKeyed(urls[k as keyof typeof urls])) {
          console.warn(`warning: ${name} has a path or query. VITE_* values are compiled into the PUBLIC bundle: never put a keyed RPC URL there.`);
        }
      }
    },
    transformIndexHtml: {
      order: "pre",
      handler: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: contentSecurityPolicy(env) }, injectTo: "head-prepend" }],
    },
  };
}

// Static site: everything runs in the browser against public RPCs, and writes go through the user's own wallet.
// `base: "./"` keeps the build relocatable (any static host, a subpath, or a local file server).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  return {
    plugins: [react(), csp(env)],
    base: "./",
    // One chunk of about 665 kB (190 kB gzipped): viem plus the full contract ABIs, which the simulator needs to decode
    // reverts. Fine for a testnet tool; split it if the app grows.
    build: { target: "es2022", sourcemap: true, chunkSizeWarningLimit: 800 },
    test: {
      environment: "jsdom",
      include: ["test/**/*.test.{ts,tsx}"],
      setupFiles: ["test/setup.ts"],
      testTimeout: 20_000,
    },
  };
});
