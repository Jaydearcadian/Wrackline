import { encodeFunctionData, parseAbi, type Address } from "viem";
import { CHAINS, DEPLOYMENTS, abis, compileRules, defaultRelayRules, type CompiledRule, type PreparedTx, type RelayRule } from "@wrackline/sdk";

/**
 * Two DEMO HARNESS writes the web app adds on top of the relay's allowlist, so a visitor can try the stack end to end:
 *
 *  - mint on Talos' open-mint test USDC (Base Sepolia), to get tokens to deposit;
 *  - emitWithdrawal on the detection demo's MetricEmitter (Sepolia), to fire a metric the detector watches.
 *
 * Both functions are already callable by anyone on-chain; listing them here grants nothing new. They are deliberately
 * NOT in the SDK's default relay policy, which refuses every mint (packages/sdk/test/relay.test.ts), so the HTTP API's
 * broadcast path stays narrower than this app. The wallet sends them directly; nothing passes through a server.
 */
export const metricEmitterAbi = parseAbi(["function emitWithdrawal(address account, uint256 amount)"]);

export function webRules(): RelayRule[] {
  const token = DEPLOYMENTS.live.baseSepolia.talosTestUsdc.toLowerCase();
  const rules = defaultRelayRules().map((r) =>
    r.chain === "baseSepolia" && r.address.toLowerCase() === token
      ? { ...r, label: "Talos test USDC (approve; open test mint)", abi: abis.talosTestUsdcAbi as never, functions: [...r.functions, "mint"] }
      : r,
  );
  rules.push({ label: "Demo harness: metric emitter", chain: "sepolia", address: DEPLOYMENTS.detection.sepolia.metricEmitter, abi: metricEmitterAbi, functions: ["emitWithdrawal"] });
  return rules;
}

let compiled: CompiledRule[] | undefined;
export const WEB_RULES = (): CompiledRule[] => (compiled ??= compileRules(webRules()));

export function prepareMintTestUsdc(to: Address, amount: bigint): PreparedTx {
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
    requires: ["None to emit. To freeze anything, the detector must be armed (not latched) and funded."],
  };
}
