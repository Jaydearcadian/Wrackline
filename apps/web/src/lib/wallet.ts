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

/**
 * Re-read the wallet's selected account and network immediately before a send. The run simulated as `from` on
 * `tx.chain`; if the user switched either in the wallet since then, a wallet that ignores the `from` or `chainId` fields
 * would sign something that was never simulated, so stop instead.
 */
export async function assertWalletReady(p: Eip1193, from: Address, tx: PreparedTx): Promise<void> {
  const now = await readAccount(p);
  if (!now || now.toLowerCase() !== from.toLowerCase()) {
    throw new WalletError(`The wallet's account is now ${now ?? "not connected"}, but the transaction was simulated as ${from}. Nothing was sent. Switch back, or review and run again.`);
  }
  const want = CHAINS[tx.chain].chain.id;
  if (tx.chainId !== want) throw new WalletError(`The step says chain ${tx.chainId} but targets ${CHAINS[tx.chain].chain.name} (${want}). Nothing was sent.`);
  const id = await readChainId(p);
  if (id !== want) {
    const name = CHAIN_BY_ID[id]?.chain.name ?? `chain ${id}`;
    throw new WalletError(`The wallet switched to ${name} before sending; this step is for ${CHAINS[tx.chain].chain.name}. Nothing was sent.`);
  }
}

/**
 * Ask the wallet to sign and send one prepared transaction, after checking the wallet is still on the simulated account
 * and the step's chain. Returns the hash the wallet reports.
 */
export async function sendPrepared(p: Eip1193, from: Address, tx: PreparedTx): Promise<Hex> {
  await assertWalletReady(p, from, tx);
  const hash = (await p.request({
    method: "eth_sendTransaction",
    params: [{ from, to: tx.to, data: tx.data, value: toHex(tx.value), chainId: toHex(tx.chainId) }],
  })) as Hex;
  if (typeof hash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(hash)) throw new WalletError(`The wallet returned an unexpected result: ${String(hash).slice(0, 80)}`);
  return hash;
}

/** The fields of a transaction as the chain reports it (viem's `getTransaction`) that must equal what was simulated. */
export interface SeenTx { from: Address; to: Address | null; input: Hex; value: bigint; chainId?: number }

/** Every way the transaction the chain holds under the wallet's hash differs from the reviewed step. Empty if it matches. */
export function sentTxMismatches(got: SeenTx, tx: PreparedTx, from: Address): string[] {
  const out: string[] = [];
  if (got.from.toLowerCase() !== from.toLowerCase()) out.push(`sent from ${got.from}, simulated as ${from}`);
  if ((got.to ?? "").toLowerCase() !== tx.to.toLowerCase()) out.push(`sent to ${got.to ?? "no address"}, reviewed ${tx.to}`);
  if (got.input.toLowerCase() !== tx.data.toLowerCase()) out.push("the calldata differs from the reviewed step");
  if (got.value !== tx.value) out.push(`value ${got.value} wei, reviewed ${tx.value} wei`);
  if (got.chainId !== undefined && got.chainId !== tx.chainId) out.push(`chain id ${got.chainId}, reviewed ${tx.chainId}`);
  return out;
}
