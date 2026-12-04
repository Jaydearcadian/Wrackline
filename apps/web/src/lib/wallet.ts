import { getAddress, toHex, type Address, type Hex } from "viem";
import { CHAINS, CHAIN_BY_ID, type ChainKey, type PreparedTx } from "@wrackline/sdk";
import { EXPLORERS } from "./format";

/**
 * The only signer in this app is the user's own browser wallet, through the standard EIP-1193 provider
 * (`window.ethereum`). The app never sees a key: it asks the wallet to send a transaction the SDK prepared, and the
 * wallet shows it to the user before signing.
 */
export interface Eip1193 {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
  on?(event: string, listener: (...args: any[]) => void): void;
  removeListener?(event: string, listener: (...args: any[]) => void): void;
}

export function getInjectedProvider(): Eip1193 | undefined {
  return typeof window !== "undefined" ? ((window as unknown as { ethereum?: Eip1193 }).ethereum ?? undefined) : undefined;
}

export class WalletError extends Error {
  constructor(message: string, public readonly code?: number) {
    super(message);
    this.name = "WalletError";
  }
}

function codeOf(e: unknown): number | undefined {
  const any = e as { code?: unknown; data?: { originalError?: { code?: unknown } } };
  if (typeof any?.code === "number") return any.code;
  const inner = any?.data?.originalError?.code;
  return typeof inner === "number" ? inner : undefined;
}

/** Turn a wallet error into a sentence. 4001 is the standard "user rejected" code. */
export function walletErrorText(e: unknown): string {
  const code = codeOf(e);
  if (code === 4001) return "You rejected the request in your wallet. Nothing was sent.";
  if (code === 4100) return "The wallet has not authorised this site. Connect first.";
  if (code === -32002) return "A request is already open in your wallet. Finish or close it there.";
  const msg = (e as { message?: unknown })?.message;
  return typeof msg === "string" ? msg.slice(0, 240) : String(e).slice(0, 240);
}

export async function requestAccount(p: Eip1193): Promise<Address> {
  const accounts = (await p.request({ method: "eth_requestAccounts" })) as string[];
  if (!accounts?.[0]) throw new WalletError("The wallet returned no account.");
  return getAddress(accounts[0]);
}

export async function readAccount(p: Eip1193): Promise<Address | undefined> {
  const accounts = (await p.request({ method: "eth_accounts" })) as string[];
  return accounts?.[0] ? getAddress(accounts[0]) : undefined;
}

export async function readChainId(p: Eip1193): Promise<number> {
  return Number(BigInt((await p.request({ method: "eth_chainId" })) as string));
}

/** EIP-3085 parameters, so a wallet without Reactive Lasna can add it in one click. */
export function addChainParams(key: ChainKey) {
  const c = CHAINS[key].chain;
  return {
    chainId: toHex(c.id),
    chainName: c.name,
    nativeCurrency: c.nativeCurrency,
    rpcUrls: [CHAINS[key].defaultRpc],
    blockExplorerUrls: [EXPLORERS[key]],
  };
}

/** Switch the wallet to `key`, adding the chain first if the wallet does not know it (error 4902). */
export async function ensureChain(p: Eip1193, key: ChainKey): Promise<void> {
  const want = CHAINS[key].chain.id;
  if ((await readChainId(p)) === want) return;
  const switchTo = () => p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: toHex(want) }] });
  try {
    await switchTo();
  } catch (e) {
    if (codeOf(e) !== 4902) throw e;
    await p.request({ method: "wallet_addEthereumChain", params: [addChainParams(key)] });
    if ((await readChainId(p)) !== want) await switchTo();
  }
  const now = await readChainId(p);
  if (now !== want) {
    const name = CHAIN_BY_ID[now]?.chain.name ?? `chain ${now}`;
    throw new WalletError(`The wallet is on ${name}, not ${CHAINS[key].chain.name}. Switch it and try again.`);
  }
}

/** Ask the wallet to sign and send one prepared transaction. Returns the hash the wallet reports. */
export async function sendPrepared(p: Eip1193, from: Address, tx: PreparedTx): Promise<Hex> {
  const hash = (await p.request({
    method: "eth_sendTransaction",
    params: [{ from, to: tx.to, data: tx.data, value: toHex(tx.value), chainId: toHex(tx.chainId) }],
  })) as Hex;
  if (typeof hash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(hash)) throw new WalletError(`The wallet returned an unexpected result: ${String(hash).slice(0, 80)}`);
  return hash;
}
