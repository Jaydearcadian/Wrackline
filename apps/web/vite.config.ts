/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Static site: everything runs in the browser against public RPCs, and writes go through the user's own wallet.
// `base: "./"` keeps the build relocatable (any static host, a subpath, or a local file server).
export default defineConfig({
  plugins: [react()],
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
});
