#!/usr/bin/env node
// Pack @wrackline/sdk, install the tarball into a throwaway consumer with viem, and check what a user gets:
//   - `import` (ESM) and `require` (CommonJS) of the root and of subpaths, and `@wrackline/sdk/package.json`;
//   - TypeScript resolution under `nodenext` (ESM and CJS files) and `bundler`;
//   - a functional pass (sign a transaction with viem, run it through the relay checks, decode a revert, net a ring)
//     against the installed viem, so `--viem 2.21.0` tests the declared peer floor.
// Usage: node scripts/smoke-pack.mjs [--viem <version>] [--keep]. Needs the npm registry (or a warm npm cache).
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const viem = arg("--viem") ?? "latest";
const keep = process.argv.includes("--keep");
const floorRun = viem !== "latest";
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

const tmp = mkdtempSync(join(tmpdir(), "wrackline-sdk-smoke-"));
const results = [];
const check = (name, fn) => {
  try { const out = fn(); results.push({ name, ok: true }); return out; }
  catch (e) { results.push({ name, ok: false, error: String(e.stderr || e.stdout || e.message).slice(0, 2000) }); }
};
try {
  // prepack (a clean build) runs first and may print before npm's JSON.
  const packOut = run("npm", ["pack", "--json", "--loglevel=error", "--pack-destination", tmp], pkgDir);
  const packed = JSON.parse(packOut.slice(packOut.search(/^\[/m)))[0];
  const tarball = join(tmp, packed.filename);
  console.log(`packed ${packed.filename}: ${packed.entryCount} files, ${packed.size} bytes (${packed.unpackedSize} unpacked)`);
  const app = join(tmp, "app");
  run("mkdir", ["-p", app]);
  writeFileSync(join(app, "package.json"), JSON.stringify({ name: "consumer", private: true, type: "module" }));
  run("npm", ["install", "--no-audit", "--no-fund", "--loglevel=error", tarball, `viem@${viem}`, "typescript@5", "@types/node@22"], app);
  const installed = JSON.parse(run("node", ["-p", "JSON.stringify(require('viem/package.json').version)"], app));
  console.log(`installed viem ${installed}`);

  writeFileSync(join(app, "esm.mjs"), `
import * as sdk from "@wrackline/sdk";
import { wracklineGateAbi } from "@wrackline/sdk/abis";
import { previewClearing } from "@wrackline/sdk/clearing";
import { WracklineError } from "@wrackline/sdk/errors";
import pkg from "@wrackline/sdk/package.json" with { type: "json" };
import { createRequire } from "node:module";
if (typeof sdk.createClients !== "function" || !wracklineGateAbi.length || typeof previewClearing !== "function") throw new Error("esm exports");
if (pkg.name !== "@wrackline/sdk") throw new Error("package.json subpath");
// The CommonJS copy's errors are recognised by the ESM copy's isWracklineError (dual-package hazard).
const cjs = createRequire(import.meta.url)("@wrackline/sdk");
if (!sdk.isWracklineError(new cjs.WracklineError("ABORTED", "x"), "ABORTED")) throw new Error("brand across copies");
if (!(new WracklineError("ABORTED", "x") instanceof sdk.WracklineError)) throw new Error("errors subpath is the same module");
console.log("esm ok", Object.keys(sdk).length, "exports");
`);
  writeFileSync(join(app, "cjs.cjs"), `
const sdk = require("@wrackline/sdk");
const { prepareTrip } = require("@wrackline/sdk/breaker");
const { wracklineGateAbi } = require("@wrackline/sdk/abis");
if (typeof sdk.createClients !== "function" || typeof prepareTrip !== "function" || !wracklineGateAbi.length) throw new Error("cjs exports");
console.log("cjs ok", Object.keys(sdk).length, "exports");
`);
  writeFileSync(join(app, "functional.mjs"), `
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { encodeErrorResult } from "viem";
import { DEPLOYMENTS, abis, clearing, createClients, decodeRevert, inspectSignedTransaction, prepareCommit, prepareReclaim, toJSONSafe, toTransactionRequest } from "@wrackline/sdk";
const acct = privateKeyToAccount(generatePrivateKey());
const gate = DEPLOYMENTS.live.baseSepolia.gate;
const tx = prepareReclaim(gate, "0x" + "11".repeat(32));
const raw = await acct.signTransaction({ ...toTransactionRequest(tx), type: "eip1559", nonce: 0, gas: 100000n, maxFeePerGas: 1n, maxPriorityFeePerGas: 1n });
const i = await inspectSignedTransaction(raw);
if (!i.ok) throw new Error("relay refused a good tx: " + i.reasons.join("; "));
const bad = await inspectSignedTransaction(await acct.signTransaction({ to: gate, data: "0x12345678", chainId: 84532, nonce: 0, gas: 1n, maxFeePerGas: 1n, maxPriorityFeePerGas: 1n }));
if (bad.ok) throw new Error("relay accepted an unknown selector");
const err = abis.wracklineGateAbi.find((x) => x.type === "error" && x.inputs.length === 0);
if (err && decodeRevert(encodeErrorResult({ abi: [err], errorName: err.name })).name !== err.name) throw new Error("decodeRevert");
const p = clearing.previewClearing([{ debtor: "0x" + "aa".repeat(20), creditor: "0x" + "bb".repeat(20), amount: 100n }, { debtor: "0x" + "bb".repeat(20), creditor: "0x" + "cc".repeat(20), amount: 80n }, { debtor: "0x" + "cc".repeat(20), creditor: "0x" + "aa".repeat(20), amount: 60n }]);
if (p.moved !== 40n) throw new Error("netting");
const c = createClients();
if (!c.baseSepolia || !c.lasna || !c.sepolia) throw new Error("clients");
if (prepareCommit(gate, { originChainId: 1, originContract: gate, key: "0x" + "00".repeat(32), beneficiary: gate, sponsor: gate, token: gate, amount: 1n, reclaimAfter: 1n }).length !== 2) throw new Error("commit");
JSON.stringify(toJSONSafe(p));
console.log("functional ok");
`);
  check("import (ESM, root + subpaths + package.json)", () => process.stdout.write(run("node", ["esm.mjs"], app)));
  check("require (CommonJS, root + subpaths)", () => process.stdout.write(run("node", ["cjs.cjs"], app)));
  check(`functional pass with viem ${installed}`, () => process.stdout.write(run("node", ["functional.mjs"], app)));

  const tsSrc = `import { createClients, diagnoseWatch, isWracklineError, type Clients, type Diagnosis, type PreparedTx } from "@wrackline/sdk";
import { wracklineGateAbi } from "@wrackline/sdk/abis";
import { previewClearing, type ClearingPreview } from "@wrackline/sdk/clearing";
const c: Clients = createClients();
const d: Promise<Diagnosis> = diagnoseWatch(c, "0x0000000000000000000000000000000000000001");
const p: ClearingPreview = previewClearing([]);
const n: number = wracklineGateAbi.length;
const ok: boolean = isWracklineError(new Error());
export type T = PreparedTx;
void d; void p; void n; void ok;
`;
  writeFileSync(join(app, "types-esm.mts"), tsSrc);
  writeFileSync(join(app, "types-cjs.cts"), tsSrc);
  writeFileSync(join(app, "tsconfig.nodenext.json"), JSON.stringify({ compilerOptions: { module: "nodenext", moduleResolution: "nodenext", target: "es2022", strict: true, noEmit: true, skipLibCheck: floorRun, types: ["node"] }, files: ["types-esm.mts", "types-cjs.cts"] }));
  writeFileSync(join(app, "types-bundler.ts"), tsSrc);
  writeFileSync(join(app, "tsconfig.bundler.json"), JSON.stringify({ compilerOptions: { module: "esnext", moduleResolution: "bundler", target: "es2022", strict: true, noEmit: true, skipLibCheck: true, types: ["node"] }, files: ["types-bundler.ts"] }));
  // With the latest viem, every .d.ts (ours and viem's) is type-checked. Old viem releases ship dependency types that
  // newer TypeScript rejects (viem 2.21.0's webauthn-p256 under TS 5.9), so a floor run skips library checks.
  check(`TypeScript nodenext (ESM .mts and CJS .cts${floorRun ? ", skipLibCheck" : ", full library check"})`, () => run("npx", ["tsc", "-p", "tsconfig.nodenext.json"], app));
  check("TypeScript bundler", () => run("npx", ["tsc", "-p", "tsconfig.bundler.json"], app));
} finally {
  for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.ok ? "" : `\n${r.error}`}`);
  if (keep) console.log(`kept ${tmp}`); else rmSync(tmp, { recursive: true, force: true });
}
process.exit(results.length && results.every((r) => r.ok) ? 0 : 1);
