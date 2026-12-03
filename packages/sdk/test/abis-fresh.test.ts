import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

// Fails if the committed abis.ts no longer matches the compiled contracts. Skipped when artifacts are not built.
const root = resolve(__dirname, "../../..");
const built = existsSync(resolve(root, "out/WracklineGate.sol/WracklineGate.json")) && existsSync(resolve(root, "origins/out-talos/TalosSagaVault.sol/TalosSagaVault.json"));

describe("abis.ts freshness", () => {
  it.skipIf(!built)("matches the compiled contracts", () => {
    expect(() => execFileSync("node", ["packages/sdk/scripts/gen-abis.mjs", "--check"], { cwd: root, stdio: "pipe" })).not.toThrow();
  });
});
