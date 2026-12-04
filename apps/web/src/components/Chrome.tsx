import { CHAIN_BY_ID, LIMITS } from "@wrackline/sdk";
import { useApp } from "../lib/context";
import { short } from "../lib/format";

export function WalletBar() {
  const { provider, account, chainId, walletError, connect, wallets, walletId, selectWallet } = useApp();
  const chainName = chainId === undefined ? undefined : (CHAIN_BY_ID[chainId]?.chain.name ?? `unsupported chain ${chainId}`);
  return (
    <div className="wallet">
      {/* W-12: with several wallet extensions installed, choose one by name (EIP-6963) instead of whichever took window.ethereum. */}
      {wallets.length > 1 && (
        <select aria-label="wallet" value={walletId} onChange={(e) => selectWallet(e.target.value)}>
          {wallets.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
      )}{" "}
      {account ? (
        <span>
          <span className="mono" title={account}>{short(account)}</span>
          {chainName && <span className="muted"> on {chainName}</span>}
        </span>
      ) : (
        <button onClick={() => void connect()}>{provider ? "Connect wallet" : "No wallet: read-only"}</button>
      )}
      {walletError && <div className="error small" role="alert">{walletError}</div>}
    </div>
  );
}

export function LimitsFooter() {
  return (
    <footer className="limits">
      <h2>What this does not guarantee</h2>
      <ul>
        {LIMITS.map((l) => <li key={l.id}>{l.text}</li>)}
        <li>Every contract here is deployed and controlled by the same operator. The origins are not independent parties.</li>
        <li>This app holds no key and signs nothing. Writes are sent by your own wallet after a simulation; reads use public RPCs.</li>
      </ul>
    </footer>
  );
}
