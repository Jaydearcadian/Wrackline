import { erc20Abi, type Address } from "viem";
import type { Clients } from "@wrackline/sdk";

export interface TokenInfo {
  address: Address;
  symbol: string;
  decimals: number;
  /** The connected account's wallet balance, if an account is given. */
  balance?: bigint;
}

/** Read an ERC-20 on Base Sepolia. Decimals come from the token: Talos' test USDC is 6, Cleara's mock token is 18. */
export async function readToken(clients: Clients, address: Address, account?: Address): Promise<TokenInfo> {
  const c = clients.baseSepolia;
  const [symbol, decimals, balance] = await Promise.all([
    c.readContract({ address, abi: erc20Abi, functionName: "symbol" }).catch(() => "TOKEN"),
    c.readContract({ address, abi: erc20Abi, functionName: "decimals" }),
    account ? c.readContract({ address, abi: erc20Abi, functionName: "balanceOf", args: [account] }) : Promise.resolve(undefined),
  ]);
  return { address, symbol, decimals, balance };
}
