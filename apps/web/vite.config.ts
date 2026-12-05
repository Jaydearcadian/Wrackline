/// <reference types="vitest/config" />
import { createRequire } from "node:module";
import { dirname } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { contentSecurityPolicy, looksKeyed, privyEnabled, RPC_ENV, rpcUrls } from "./src/lib/rpc";

/**
 * W-09: write the Content-Security-Policy into the built index.html, with `connect-src` generated from the RPC
 * endpoints this build uses (VITE_WRACKLINE_RPC_* overrides, else the public defaults), plus Privy's documented
 * origins only when the build has a Privy app id. Build only: the dev server injects inline scripts and a websocket
 * for hot reload, which the policy would block.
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
      if (!privyEnabled(env)) console.warn("note: no VITE_PRIVY_APP_ID: this build has no GitHub sign-in and uses browser wallets only.");
    },
    transformIndexHtml: {
      order: "pre",
      handler: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: contentSecurityPolicy(env) }, injectTo: "head-prepend" }],
    },
  };
}

// The app, wagmi and Privy all use the SDK's copy of viem: one copy in the bundle, and one set of types. (Privy pins an
// older viem as a dependency; npm nests it under apps/web/node_modules, where the app would otherwise pick it up.)
const fromSdk = createRequire(createRequire(import.meta.url).resolve("@wrackline/sdk/package.json"));
const VIEM_DIR = dirname(fromSdk.resolve("viem/package.json"));

// Static site: everything runs in the browser against public RPCs, and writes go through the user's own wallet.
// `base: "./"` keeps the build relocatable (any static host, a subpath such as .../docs/moodboard/app/, or a local server).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  return {
    plugins: [react(), csp(env)],
    base: "./",
    define: { __PRIVY_ENABLED__: JSON.stringify(privyEnabled(env)) },
    resolve: { alias: [{ find: /^viem($|\/)/, replacement: `${VIEM_DIR}$1` }] },
    build: {
      target: "es2022", sourcemap: true, chunkSizeWarningLimit: 1600,
      rollupOptions: {
        // Privy's and ox's published files carry /*#__PURE__*/ comments in places Rollup ignores; thousands of lines of
        // noise that hide real warnings. Everything else is still reported.
        onwarn(w, warn) { if (w.code !== "INVALID_ANNOTATION") warn(w); },
      },
    },
    test: {
      environment: "jsdom",
      include: ["test/**/*.test.{ts,tsx}"],
      setupFiles: ["test/setup.ts"],
      testTimeout: 20_000,
    },
  };
});
