import { CHAIN_BY_ID, LIMITS } from "@wrackline/sdk";
import { useApp } from "../lib/context";
import { short } from "../lib/format";

export function WalletBar() {
  const { provider, account, chainId, walletError, connect } = useApp();
  const chainName = chainId === undefined ? undefined : (CHAIN_BY_ID[chainId]?.chain.name ?? `unsupported chain ${chainId}`);
  return (
    <div className="wallet">
      {account ? (
        <span>
          <span className="mono" title={account}>{short(account)}</span>
          {chainName && <span className="muted"> on {chainName}</span>}
        </span>
      ) : (
        <button onClick={() => void connect()}>{provider ? "Connect wallet" : "No wallet: read-only"}</button>
      )}
      {walletError && <div className="error small">{walletError}</div>}
    </div>
  );
}

export function LimitsFooter() {
  return (
    <footer className="limits">
      <h4>What this does not guarantee</h4>
      <ul>
        {LIMITS.map((l) => <li key={l.id}>{l.text}</li>)}
        <li>Every contract here is deployed and controlled by the same operator. The origins are not independent parties.</li>
        <li>This app holds no key and signs nothing. Writes are sent by your own wallet after a simulation; reads use public RPCs.</li>
      </ul>
    </footer>
  );
}
