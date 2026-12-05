import { encodeFunctionData, type Address } from "viem";
import { testUsdAbi } from "./abis.js";
import { CHAINS } from "./chains.js";
import type { Clients } from "./clients.js";
import { WracklineError } from "./errors.js";
import type { PreparedTx } from "./types.js";

/**
 * TestUSD (tUSD): Wrackline's testnet dollar, deployed on Ethereum Sepolia and Base Sepolia. It has 6 decimals, no
 * owner and no value. Anyone can mint up to {@link TEST_USD_MAX_MINT} per call, which makes it the faucet for every
 * flow: settlements pay in it on Sepolia; payouts, guarded vaults and clearing use it on Base Sepolia.
 */

/** The chains TestUSD is deployed on. */
export type TestUsdChain = "sepolia" | "baseSepolia";

/** TestUSD's decimals: 1 tUSD is 1,000,000 base units. */
export const TEST_USD_DECIMALS = 6;

/** Largest amount one `mint` call can create: 10,000 tUSD (10,000,000,000 base units). Larger calls revert `MintTooLarge`. */
export const TEST_USD_MAX_MINT = 10_000_000_000n;

/**
 * An unsigned `TestUSD.mint(to, amount)`: the faucet. Anyone may send it; it only creates test tokens. `amount` is in
 * base units (6 decimals) and must be 1 to {@link TEST_USD_MAX_MINT}.
 */
export function prepareMintTestUsd(p: { chain: TestUsdChain; token: Address; to: Address; amount: bigint }): PreparedTx {
  if (p.chain !== "sepolia" && p.chain !== "baseSepolia") throw new WracklineError("INVALID_ARGUMENT", `TestUSD is on sepolia and baseSepolia, not ${String(p.chain)}`);
  if (p.amount <= 0n || p.amount > TEST_USD_MAX_MINT) {
    throw new WracklineError("INVALID_ARGUMENT", `amount must be 1 to ${TEST_USD_MAX_MINT} base units (10,000 tUSD); got ${p.amount}`);
  }
  return {
    chain: p.chain,
    chainId: CHAINS[p.chain].chain.id,
    to: p.token,
    data: encodeFunctionData({ abi: testUsdAbi, functionName: "mint", args: [p.to, p.amount] }),
    value: 0n,
    description: `Mint ${p.amount} base units of TestUSD ${p.token} (${formatTestUsd(p.amount)} tUSD, a test token with no value) to ${p.to} on ${CHAINS[p.chain].chain.name}.`,
    requires: ["The sender has a little ETH on this chain for gas.", "The amount is at most 10,000 tUSD per call."],
  };
}

/** The tUSD balance of `account`, in base units. */
export async function getTestUsdBalance(clients: Clients, chain: TestUsdChain, token: Address, account: Address): Promise<bigint> {
  try {
    return await clients[chain].readContract({ address: token, abi: testUsdAbi, functionName: "balanceOf", args: [account] });
  } catch (e) {
    throw new WracklineError("READ_FAILED", `Could not read the TestUSD balance of ${account} on ${CHAINS[chain].chain.name}.`, { cause: e });
  }
}

/** Base units to a decimal string with 2 to 6 places: 1500000n is "1.50", 1234567n is "1.234567". */
export function formatTestUsd(amount: bigint): string {
  const neg = amount < 0n, v = neg ? -amount : amount;
  const frac = (v % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "").padEnd(2, "0");
  return `${neg ? "-" : ""}${v / 1_000_000n}.${frac}`;
}
