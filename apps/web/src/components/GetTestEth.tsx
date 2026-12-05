import type { Address } from "viem";
import { ExtMark } from "./art";
import { DEPLOYMENTS, type ChainKey } from "@wrackline/sdk";
import { FAUCETS } from "../config";
import { CHAIN_LABEL } from "../lib/format";
import { CopyButton } from "./ui";

/**
 * Where to get test gas for a chain. Only Base Sepolia has a link (Base's own faucet list); for the others the app says
 * what to do rather than guess a faucet URL.
 */
export function GetTestEth({ chain, account, compact }: { chain: ChainKey; account?: Address; compact?: boolean }) {
  return (
    <div className={`get-eth${compact ? " compact" : ""}`} role="note" aria-label={`Get test gas for ${CHAIN_LABEL[chain]}`}>
      <strong>Get test {chain === "lasna" ? "REACT" : "ETH"}</strong>
      {chain === "baseSepolia" ? (
        <p>
          Test ETH on Base Sepolia is free from a faucet. Paste your address there:{" "}
          <a href={FAUCETS.baseSepolia.url} target="_blank" rel="noreferrer">{FAUCETS.baseSepolia.label} <ExtMark /></a>
        </p>
      ) : chain === "sepolia" ? (
        <p>Get Sepolia ETH from any public Sepolia faucet, then run again.</p>
      ) : (
        <p>
          REACT on Lasna comes from Reactive's faucet: send Sepolia ETH from your wallet to{" "}
          <span className="mono">{DEPLOYMENTS.infrastructure.reactFaucetSepolia}</span> on Sepolia and the same address receives REACT on
          Lasna (at most 5 ETH per transaction). This app does not send that transfer for you.
        </p>
      )}
      {account && <p className="small">Your address: <span className="mono">{account}</span> <CopyButton text={account} label="Copy address" /></p>}
    </div>
  );
}
