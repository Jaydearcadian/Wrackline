import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useEffect, useId, useRef, useState } from "react";
import type { Address } from "viem";
import { useApp } from "../lib/context";
import { CHAIN_LABEL, addressUrl, fmtAmount, short } from "../lib/format";
import { useAsync } from "../lib/useAsync";
import { CHAIN_LOGO, chainKeyOf } from "../wallet/chains";
import type { ChainKey } from "@wrackline/sdk";
import { Avatar, Icon, StatusDot } from "./art";
import { GetTestEth } from "./GetTestEth";

/** A chain's official mark on a small white disc (the footer's Built on pattern, B19). */
export function ChainMark({ chain, size = 22 }: { chain: ChainKey; size?: number }) {
  const px = Math.round(size * CHAIN_LOGO[chain].scale);
  return (
    <span className="cmark" style={{ width: size, height: size }}>
      <img src={CHAIN_LOGO[chain].src} alt="" width={px} height={px} decoding="async" />
    </span>
  );
}

/**
 * The connect-wallet widget at the top right of the main panel, built on RainbowKit's ConnectButton.Custom so it is
 * drawn with the app's own pills. Disconnected: one "Connect wallet" pill that opens RainbowKit's wallet list.
 * Connected: a chain chip (the chain's mark and name; it opens RainbowKit's network list) and an account chip (the
 * balance on that chain, a drawn avatar and the short address) that opens the account menu: Copy address, View on
 * explorer, Get test ETH (the Base Sepolia balance, then Base's faucet list), Disconnect.
 */
export function WalletWidget() {
  return (
    <ConnectButton.Custom>
      {({ account, chain, openChainModal, openConnectModal, mounted }) => {
        const ready = mounted;
        if (!ready || !account || !chain) {
          return (
            <div className="wallet-widget">
              <button type="button" className="btn btn-primary wallet-connect" onClick={openConnectModal} disabled={!ready}>
                <Icon name="wallet" size={18} /> Connect wallet
              </button>
            </div>
          );
        }
        const key = chainKeyOf(chain.id);
        return (
          <div className="wallet-widget">
            {chain.unsupported || !key ? (
              <button type="button" className="wallet-chip chain-chip wrong" onClick={openChainModal} aria-label={`The wallet is on chain ${chain.id}, which this app does not use. Switch network`}>
                <StatusDot status="warning" /> <span className="chip-text">Wrong network</span>
              </button>
            ) : (
              <button type="button" className="wallet-chip chain-chip" onClick={openChainModal} aria-label={`Network: ${CHAIN_LABEL[key]}. Switch network`} title={CHAIN_LABEL[key]}>
                <ChainMark chain={key} />
                <span className="chip-text chain-name" aria-hidden="true">{CHAIN_LABEL[key]}</span>
              </button>
            )}
            <AccountMenu address={account.address as Address} chain={key} balance={account.displayBalance} />
          </div>
        );
      }}
    </ConnectButton.Custom>
  );
}

function AccountMenu({ address, chain, balance }: { address: Address; chain?: ChainKey; balance?: string }) {
  const { disconnect } = useApp();
  const [menu, setMenu] = useState(false);
  const [fund, setFund] = useState(false);
  const [copied, setCopied] = useState("");
  const menuId = useId();
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const fundRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const onDoc = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node) && !btnRef.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [menu]);
  useEffect(() => { if (fund) fundRef.current?.focus(); }, [fund]);

  const close = (refocus = true) => { setMenu(false); if (refocus) btnRef.current?.focus(); };
  const onMenuKey = (e: React.KeyboardEvent) => {
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
    else if (e.key === "Home") { e.preventDefault(); items[0]?.focus(); }
    else if (e.key === "End") { e.preventDefault(); items.at(-1)?.focus(); }
    else if (e.key === "Tab") setMenu(false);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(address); setCopied("Address copied"); } catch { setCopied("Copy blocked by the browser"); }
    setTimeout(() => setCopied(""), 1600);
    close();
  };
  const explorerChain: ChainKey = chain ?? "baseSepolia";

  return (
    <div className="account-menu">
      <button ref={btnRef} type="button" className="wallet-chip account-chip" aria-haspopup="menu" aria-expanded={menu} aria-controls={menu ? menuId : undefined}
        aria-label={`${balance ? `${balance} ` : ""}${short(address)}, account menu`} title={address} onClick={() => setMenu((m) => !m)}>
        {balance && <span className="chip-text balance" aria-hidden="true">{balance}</span>}
        <Avatar seed={address} size={22} />
        <span className="chip-text mono" aria-hidden="true">{short(address)}</span>
        <Icon name="caret" size={16} className="caret" />
      </button>
      {menu && (
        <div className="menu down" role="menu" id={menuId} ref={menuRef} aria-label="Account" onKeyDown={onMenuKey}>
          <button role="menuitem" tabIndex={-1} onClick={() => void copy()}><Icon name="copy" size={16} /> Copy address</button>
          <a role="menuitem" tabIndex={-1} href={addressUrl(explorerChain, address)} target="_blank" rel="noreferrer" onClick={() => close(false)}>
            <Icon name="external" size={16} /> View on explorer<span className="sr-only"> ({CHAIN_LABEL[explorerChain]}, opens in a new tab)</span>
          </a>
          <button role="menuitem" tabIndex={-1} onClick={() => { setFund(true); setMenu(false); }}><Icon name="fuel" size={16} /> Get test ETH</button>
          <button role="menuitem" tabIndex={-1} onClick={() => { close(); void disconnect(); }}><Icon name="signout" size={16} /> Disconnect</button>
        </div>
      )}
      <span className="sr-only" role="status">{copied}</span>
      {fund && (
        <div className="wallet-pop" role="dialog" aria-label="Get test ETH" tabIndex={-1} ref={fundRef}
          onKeyDown={(e) => { if (e.key === "Escape") { setFund(false); btnRef.current?.focus(); } }}>
          <FundPop account={address} />
          <button type="button" className="btn btn-sm" onClick={() => { setFund(false); btnRef.current?.focus(); }}>Close</button>
        </div>
      )}
    </div>
  );
}

/** "Get test ETH" from the account menu: the Base Sepolia balance, then Base's faucet list and the address to paste. */
function FundPop({ account }: { account: Address }) {
  const { clients } = useApp();
  const bal = useAsync(() => clients.baseSepolia.getBalance({ address: account }), [clients, account]);
  return (
    <>
      <p className="small" role="status">
        {bal.data !== undefined ? `You have ${fmtAmount(bal.data, 18, 6)} ETH on Base Sepolia.` : bal.error ? "Couldn't read your Base Sepolia balance." : "Reading your Base Sepolia balance…"}
      </p>
      <GetTestEth chain="baseSepolia" account={account} compact />
    </>
  );
}
