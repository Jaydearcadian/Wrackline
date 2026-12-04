import { decodeFunctionData, encodeFunctionData, parseAbi, type Address } from "viem";
import { CHAINS, DEPLOYMENTS, abis, compileRules, defaultRelayRules, type CompiledRule, type PreparedTx, type RelayRule } from "@wrackline/sdk";
import { InputError } from "./format";

/**
 * Writes the web app adds on top of the relay's allowlist. The wallet sends them directly; nothing passes through a
 * server. They are deliberately NOT in the SDK's default relay policy, so the HTTP API's broadcast path stays narrower
 * than this app.
 *
 * Two DEMO HARNESS writes, so a visitor can try the stack end to end:
 *  - mint on Talos' open-mint test USDC (Base Sepolia), to get tokens to deposit. Callable by anyone on-chain;
 *  - emitWithdrawal on the detection demo's MetricEmitter (Sepolia), to fire a metric the detector watches. Since audit
 *    C-09 only the emitter's OWNER (its deployer) may call it; anyone else reverts NotOwner, which the simulation shows.
 *
 * Two ADMIN writes, the propose steps of the two-step handovers (the relay allows only the accept steps):
 *  - transferOwnership(next) on the guardian controller (Sepolia), from its owner;
 *  - setGuardian(next) on a breaker receiver (Base Sepolia), from its guardian.
 * Both are restricted on-chain to the current holder and change nothing until `next` accepts.
 */
export const metricEmitterAbi = parseAbi([
  "function emitWithdrawal(address account, uint256 amount)",
  "function OWNER() view returns (address)",
  "error NotOwner(address caller)",
]);

/** The web-only functions added to an SDK relay rule, by (chain, address). */
const WEB_ONLY: { chain: string; address: () => string; functions: string[]; label?: string; abi?: unknown }[] = [
  { chain: "baseSepolia", address: () => DEPLOYMENTS.live.baseSepolia.talosTestUsdc, functions: ["mint"], label: "Talos test USDC (approve; open test mint)", abi: abis.talosTestUsdcAbi },
  { chain: "sepolia", address: () => DEPLOYMENTS.breaker.sepolia.controller, functions: ["transferOwnership"] },
  { chain: "baseSepolia", address: () => DEPLOYMENTS.breaker.baseSepolia.receiver, functions: ["setGuardian"] },
  { chain: "baseSepolia", address: () => DEPLOYMENTS.detection.baseSepolia.receiver, functions: ["setGuardian"] },
];

export function webRules(): RelayRule[] {
  const rules = defaultRelayRules().map((r) => {
    const extra = WEB_ONLY.find((x) => x.chain === r.chain && x.address().toLowerCase() === r.address.toLowerCase());
    return extra ? { ...r, ...(extra.label ? { label: extra.label } : {}), ...(extra.abi ? { abi: extra.abi as never } : {}), functions: [...r.functions, ...extra.functions] } : r;
  });
  rules.push({ label: "Demo harness: metric emitter", chain: "sepolia", address: DEPLOYMENTS.detection.sepolia.metricEmitter, abi: metricEmitterAbi, functions: ["emitWithdrawal"] });
  return rules;
}

let compiled: CompiledRule[] | undefined;
export const WEB_RULES = (): CompiledRule[] => (compiled ??= compileRules(webRules()));

/** Largest test-USDC mint the app builds or sends in one step: 1,000,000 tokens at 6 decimals. */
export const MAX_HARNESS_MINT = 1_000_000n * 10n ** 6n;

/**
 * Argument checks the web app adds on top of the (chain, contract, function) allowlist for the demo harness writes.
 * The allowlist and the SDK's simulator already require calldata that decodes and re-encodes exactly (checkCall).
 * This narrows `mint` further: only to the connected account, and at most MAX_HARNESS_MINT. `emitWithdrawal` is
 * owner-only on-chain (audit C-09): the simulation of any other sender decodes NotOwner, so it gets no extra rule here.
 *
 * Like the allowlist, this is a self-check over transactions the app builds itself, not a boundary against a modified
 * bundle. The boundary is the wallet prompt. Returns the reasons a step is refused; empty means allowed.
 */
export function harnessPolicyReasons(tx: Pick<PreparedTx, "chain" | "to" | "data">, from: Address): string[] {
  const token = DEPLOYMENTS.live.baseSepolia.talosTestUsdc.toLowerCase();
  if (tx.chain !== "baseSepolia" || tx.to.toLowerCase() !== token) return [];
  let dec;
  try {
    dec = decodeFunctionData({ abi: abis.talosTestUsdcAbi, data: tx.data });
  } catch {
    return []; // not decodable: the allowlist refuses it with its own reason
  }
  if (dec.functionName !== "mint") return [];
  const [to, amount] = dec.args as readonly [Address, bigint];
  const out: string[] = [];
  if (to.toLowerCase() !== from.toLowerCase()) out.push(`the demo mint goes only to the connected account (${from}), not ${to}`);
  if (amount > MAX_HARNESS_MINT) out.push(`the demo mint is capped at ${MAX_HARNESS_MINT} base units (1,000,000 tokens)`);
  return out;
}

export function prepareMintTestUsdc(to: Address, amount: bigint): PreparedTx {
  if (amount > MAX_HARNESS_MINT) throw new InputError("amount: at most 1,000,000 test USDC per mint");
  return {
    chain: "baseSepolia", chainId: CHAINS.baseSepolia.chain.id, to: DEPLOYMENTS.live.baseSepolia.talosTestUsdc, value: 0n,
    data: encodeFunctionData({ abi: abis.talosTestUsdcAbi, functionName: "mint", args: [to, amount] }),
    description: `DEMO HARNESS. Mint ${amount} units of Talos' open-mint test USDC to ${to}. Worthless testnet tokens.`,
    requires: ["None: the test token lets anyone mint."],
  };
}

export function prepareEmitMetric(account: Address, amount: bigint): PreparedTx {
  return {
    chain: "sepolia", chainId: CHAINS.sepolia.chain.id, to: DEPLOYMENTS.detection.sepolia.metricEmitter, value: 0n,
    data: encodeFunctionData({ abi: metricEmitterAbi, functionName: "emitWithdrawal", args: [account, amount] }),
    description: `DEMO HARNESS. Emit Withdrawal(${account}, ${amount}) on Sepolia. If it breaches the detector's rule and the detector is armed, the detection scope freezes on Base Sepolia.`,
    requires: ["The sender is the metric emitter's OWNER (its deployer); anyone else reverts NotOwner.", "To freeze anything, the detector must be armed (not latched), active and funded."],
  };
}
