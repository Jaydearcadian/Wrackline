import { getAddress, numberToHex, type Address, type Hex } from "viem";
import type { Config, Connector } from "wagmi";
import { getConnectorClient, switchChain } from "wagmi/actions";
import { CHAINS, CHAIN_BY_ID, type ChainKey, type PreparedTx } from "@wrackline/sdk";

/**
 * The wallet operations the transaction runner uses, on top of wagmi 2. The signer is always the user's own wallet,
 * connected through RainbowKit: a browser wallet (EIP-1193, found through EIP-6963), Coinbase Smart Wallet (a passkey
 * wallet in Coinbase's popup), or a WalletConnect wallet. This app never sees a key: it asks the wallet to send a
 * transaction the SDK prepared, and the wallet shows it before signing.
 *
 * Every check reads the connector directly (`getAccounts`, `getChainId` go to the wallet's provider), not wagmi's
 * cached state, so a switch the wallet made a moment ago is seen.
 */

/** The part of a wagmi connector the checks read. */
export type WalletReader = Pick<Connector, "getAccounts" | "getChainId">;

export class WalletError extends Error {
  constructor(message: string, public readonly code?: number) {
    super(message);
    this.name = "WalletError";
  }
}

/** The EIP-1193 / JSON-RPC error code of an error, also when viem or wagmi wrapped it (`cause`, `data.originalError`). */
export function codeOf(e: unknown): number | undefined {
  let cur: unknown = e;
  for (let depth = 0; cur && depth < 6; depth++) {
    const any = cur as { code?: unknown; data?: { originalError?: { code?: unknown } }; cause?: unknown };
    if (typeof any.code === "number") return any.code;
    const inner = any.data?.originalError?.code;
    if (typeof inner === "number") return inner;
    cur = any.cause;
  }
  return undefined;
}

/** Turn a wallet error into a sentence. 4001 is the standard "user rejected" code. */
export function walletErrorText(e: unknown): string {
  if (e instanceof WalletError) return e.message;
  const code = codeOf(e);
  if (code === 4001) return "You rejected the request in your wallet. Nothing was sent.";
  if (code === 4100) return "The wallet has not authorised this site. Connect first.";
  if (code === -32002) return "A request is already open in your wallet. Finish or close it there.";
  const any = e as { shortMessage?: unknown; message?: unknown };
  const msg = typeof any?.shortMessage === "string" ? any.shortMessage : any?.message;
  return typeof msg === "string" ? msg.slice(0, 240) : String(e).slice(0, 240);
}

/** How long a chain switch may take in the wallet (the user may be reading the prompt). */
export const SWITCH_TIMEOUT_MS = 120_000;

const chainName = (id: number) => CHAIN_BY_ID[id]?.chain.name ?? `chain ${id}`;

/** The wallet's selected account (its first) and network, read from the wallet itself. */
export async function readWallet(w: WalletReader): Promise<{ account?: Address; chainId: number }> {
  const [accounts, chainId] = await Promise.all([w.getAccounts(), w.getChainId()]);
  return { account: accounts[0] ? getAddress(accounts[0]) : undefined, chainId };
}

/**
 * Switch the wallet to `key`. wagmi asks the wallet to switch and, if it does not know the chain (error 4902), to add it
 * with the parameters in the wagmi config (Reactive Lasna's RPC and explorer: src/wallet/chains.ts). The network is
 * then read back from the wallet: a wallet that says yes but stays put is caught here.
 */
export async function ensureChain(config: Config, connector: Connector, key: ChainKey): Promise<void> {
  const want = CHAINS[key].chain.id;
  if ((await connector.getChainId()) === want) return;
  // wagmi resolves the switch only when the wallet reports the new chain; a wallet that answers yes and stays put would
  // leave it waiting, so the wait is bounded and the chain is read back either way.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((r) => { timer = setTimeout(() => r("timeout"), SWITCH_TIMEOUT_MS); });
  try {
    await Promise.race([switchChain(config, { chainId: want as never, connector }), timeout]);
  } finally {
    clearTimeout(timer);
  }
  const now = await connector.getChainId();
  if (now !== want) throw new WalletError(`The wallet is on ${chainName(now)}, not ${CHAINS[key].chain.name}. Switch it and try again.`);
}

/**
 * Re-read the wallet's selected account and network immediately before a send. The run simulated as `from` on
 * `tx.chain`; if the user switched either in the wallet since then, a wallet that ignores the `from` or `chainId` fields
 * would sign something that was never simulated, so stop instead.
 */
export async function assertWalletReady(w: WalletReader, from: Address, tx: PreparedTx): Promise<void> {
  const want = CHAINS[tx.chain].chain.id;
  if (tx.chainId !== want) throw new WalletError(`The step says chain ${tx.chainId} but targets ${CHAINS[tx.chain].chain.name} (${want}). Nothing was sent.`);
  const now = await readWallet(w);
  if (!now.account || now.account.toLowerCase() !== from.toLowerCase()) {
    throw new WalletError(`The wallet's account is now ${now.account ?? "not connected"}, but the transaction was simulated as ${from}. Nothing was sent. Switch back, or review and run again.`);
  }
  if (now.chainId !== want) {
    throw new WalletError(`The wallet switched to ${chainName(now.chainId)} before sending; this step is for ${CHAINS[tx.chain].chain.name}. Nothing was sent.`);
  }
}

/**
 * Ask the wallet to sign and send one prepared transaction, after checking the wallet is still on the simulated account
 * and the step's chain. wagmi checks the account belongs to the connector, and viem checks the wallet's chain once more
 * before `eth_sendTransaction`. The request carries exactly the reviewed `to`, `data`, `value` and `chainId`; gas,
 * fees and nonce are the wallet's. Returns the hash the wallet reports.
 */
export async function sendPrepared(config: Config, connector: Connector, from: Address, tx: PreparedTx): Promise<Hex> {
  await assertWalletReady(connector, from, tx);
  // wagmi's connector client (what useWalletClient returns) checks that the connector owns `from` and is on the step's
  // chain. The request is sent through it as-is, with `chainId` in the body: viem's own sendTransaction drops that
  // field, and a wallet that validates it refuses a transaction for another chain. No retries: a retried
  // eth_sendTransaction can open a second prompt.
  const client = await getConnectorClient(config, { connector, account: from, chainId: tx.chainId as never, assertChainId: true });
  const hash = await client.request(
    { method: "eth_sendTransaction", params: [{ from, to: tx.to, data: tx.data, value: numberToHex(tx.value), chainId: numberToHex(tx.chainId) }] } as never,
    { retryCount: 0 },
  );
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
