import { readFileSync } from "node:fs";
import { defineDeployment, isChainKey, type Deployment, type KnownTarget } from "@wrackline/sdk";
import type { TargetPolicy, ToolContextOptions } from "./context.js";

/**
 * Read a deployment from a JSON file (your own contracts). Same shape as the SDK's `Deployment`;
 * `clearing.ledgerDeployedAtBlock` may be a number or a decimal string. Validated and frozen with `defineDeployment`.
 */
export function loadDeploymentFile(path: string): Deployment {
  const raw = JSON.parse(readFileSync(path, "utf8")) as Deployment & { clearing?: { ledgerDeployedAtBlock?: unknown } };
  if (raw.clearing && raw.clearing.ledgerDeployedAtBlock !== undefined) {
    const v = raw.clearing.ledgerDeployedAtBlock;
    if (!(typeof v === "number" || (typeof v === "string" && /^[0-9]+$/.test(v)))) throw new Error(`${path}: clearing.ledgerDeployedAtBlock must be a block number`);
    (raw.clearing as { ledgerDeployedAtBlock?: bigint }).ledgerDeployedAtBlock = BigInt(v);
  }
  return defineDeployment(raw as Deployment);
}

/** Parse `chain:address:label` entries separated by commas (WRACKLINE_EXTRA_TARGETS). */
export function parseExtraTargets(spec: string | undefined): KnownTarget[] {
  if (!spec) return [];
  return spec.split(",").map((s) => s.trim()).filter(Boolean).map((entry) => {
    const [chain, address, ...label] = entry.split(":");
    if (!isChainKey(chain) || !/^0x[0-9a-fA-F]{40}$/.test(address ?? "")) throw new Error(`WRACKLINE_EXTRA_TARGETS: "${entry}" is not chain:address:label`);
    return { chain, address: address as KnownTarget["address"], label: label.join(":") || "operator-listed contract" };
  });
}

/**
 * Tool-context options from the environment:
 * - `WRACKLINE_DEPLOYMENTS_FILE`: path to your own deployment JSON (default: the recorded testnet stack).
 * - `WRACKLINE_TARGET_POLICY`: `warn` (default) or `refuse` for `prepare_*` targets outside the deployment.
 * - `WRACKLINE_EXTRA_TARGETS`: further known contracts, `chain:address:label,...`.
 */
export function toolContextFromEnv(env: NodeJS.ProcessEnv = process.env): ToolContextOptions {
  const policy = env.WRACKLINE_TARGET_POLICY ?? "warn";
  if (policy !== "warn" && policy !== "refuse") throw new Error("WRACKLINE_TARGET_POLICY must be warn or refuse");
  return {
    deployments: env.WRACKLINE_DEPLOYMENTS_FILE ? loadDeploymentFile(env.WRACKLINE_DEPLOYMENTS_FILE) : undefined,
    targetPolicy: policy as TargetPolicy,
    extraTargets: parseExtraTargets(env.WRACKLINE_EXTRA_TARGETS),
  };
}
