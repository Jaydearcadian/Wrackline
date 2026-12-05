import { useEffect, useId, useRef, useState } from "react";
import { CHAIN_BY_ID } from "@wrackline/sdk";
import { useApp } from "../lib/context";
import type { Address } from "viem";
import { addressUrl, fmtAmount, short } from "../lib/format";
import { useAsync } from "../lib/useAsync";
import { Avatar, Icon } from "./art";
import { GetTestEth } from "./GetTestEth";

/**
 * The account area at the bottom of the sidebar. Signed in: avatar, GitHub handle (with Privy) or "Browser wallet",
 * the short address, and a menu (copy address, view on explorer, fund with test ETH, sign out). Signed out: "Sign in
 * with GitHub" (Privy) and "Use a browser wallet". Without a Privy app id it says GitHub sign-in is off, calmly.
 */
export function AccountCard({ collapsed }: { collapsed: boolean }) {
  const { account, chainId, auth, connectRequests } = useApp();
  const [picker, setPicker] = useState(false);
  const [menu, setMenu] = useState(false);
  const [fund, setFund] = useState(false);
  const [copied, setCopied] = useState("");
  const menuId = useId();
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // "Connect a wallet to send" elsewhere opens the wallet list here.
  useEffect(() => { if (connectRequests > 0) setPicker(true); }, [connectRequests]);
  useEffect(() => { setPicker(false); }, [account]);
  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const onDoc = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node) && !btnRef.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [menu]);

  const onMenuKey = (e: React.KeyboardEvent) => {
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") { e.preventDefault(); setMenu(false); btnRef.current?.focus(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
    else if (e.key === "Home") { e.preventDefault(); items[0]?.focus(); }
    else if (e.key === "End") { e.preventDefault(); items.at(-1)?.focus(); }
    else if (e.key === "Tab") setMenu(false);
  };

  const copy = async () => {
    if (!account) return;
    try { await navigator.clipboard.writeText(account); setCopied("Address copied"); } catch { setCopied("Copy blocked by the browser"); }
    setTimeout(() => setCopied(""), 1600);
    setMenu(false);
    btnRef.current?.focus();
  };

  if (account) {
    const chain = chainId === undefined ? undefined : CHAIN_BY_ID[chainId];
    const who = auth.github ? `@${auth.github}` : auth.embedded ? "Privy wallet" : "Browser wallet";
    return (
      <div className={`account${collapsed ? " collapsed" : ""}`}>
        <div className="account-row">
          <AccountAvatar seed={account} src={auth.githubAvatar} />
          {!collapsed && (
            <div className="account-who">
              <span className="account-name">{who}</span>
              <span className="account-sub mono" title={account}>{short(account)}{chain ? ` · ${chain.chain.name}` : chainId ? ` · chain ${chainId}` : ""}</span>
            </div>
          )}
          <button ref={btnRef} className="icon-btn" aria-haspopup="menu" aria-expanded={menu} aria-controls={menu ? menuId : undefined} aria-label={`Account menu for ${who}, ${account}`} onClick={() => setMenu((m) => !m)}>
            <Icon name="more" size={18} />
          </button>
        </div>
        {chainId !== undefined && !chain && <p className="warn small">The wallet is on chain {chainId}, which this app does not use. Steps switch it when you send.</p>}
        {menu && (
          <div className="menu" role="menu" id={menuId} ref={menuRef} aria-label="Account" onKeyDown={onMenuKey}>
            <button role="menuitem" tabIndex={-1} onClick={() => void copy()}><Icon name="copy" size={16} /> Copy address</button>
            <a role="menuitem" tabIndex={-1} href={addressUrl("baseSepolia", account)} target="_blank" rel="noreferrer" onClick={() => setMenu(false)}><Icon name="external" size={16} /> View on explorer</a>
            <button role="menuitem" tabIndex={-1} onClick={() => { setFund(true); setMenu(false); }}><Icon name="fuel" size={16} /> Get test ETH</button>
            {auth.mode === "plain" && (auth.browserWallets?.length ?? 0) > 1 && (
              <button role="menuitem" tabIndex={-1} onClick={() => { setPicker(true); setMenu(false); }}><Icon name="wallet" size={16} /> Use another wallet</button>
            )}
            <button role="menuitem" tabIndex={-1} onClick={() => { setMenu(false); void auth.signOut(); }}><Icon name="signout" size={16} /> {auth.signedIn ? "Sign out" : "Disconnect"}</button>
          </div>
        )}
        {picker && !collapsed && <WalletList />}
        <span className="sr-only" role="status">{copied}</span>
        {copied && !collapsed && <p className="small muted" aria-hidden="true">{copied}</p>}
        {fund && !collapsed && (
          <div className="fund-pop">
            <FundPop account={account} />
            <button className="btn btn-sm" onClick={() => setFund(false)}>Close</button>
          </div>
        )}
      </div>
    );
  }

  if (collapsed) {
    return (
      <div className="account collapsed">
        <button className="icon-btn" onClick={() => (auth.signInWithGitHub ? auth.signInWithGitHub() : setPicker(true))} aria-label={auth.signInWithGitHub ? "Sign in with GitHub" : "Use a browser wallet"}>
          <Icon name={auth.signInWithGitHub ? "github" : "wallet"} />
        </button>
      </div>
    );
  }

  return (
    <div className="account signed-out">
      {auth.mode === "privy" && !auth.ready && !auth.note && <p className="small muted">Starting sign-in…</p>}
      {auth.note && <p className="account-note small">{auth.note}</p>}
      {auth.signInWithGitHub && (
        <button className="btn btn-primary wide" onClick={auth.signInWithGitHub} disabled={!auth.ready}>
          <Icon name="github" size={18} /> Sign in with GitHub
        </button>
      )}
      <button className="btn wide" aria-expanded={auth.mode === "plain" ? picker : undefined} onClick={() => (auth.mode === "privy" ? void auth.connectBrowserWallet() : setPicker((p) => !p))} disabled={auth.mode === "privy" && !auth.ready}>
        <Icon name="wallet" size={18} /> Use a browser wallet
      </button>
      {auth.mode === "plain" && picker && <WalletList />}
      {auth.error && <p className="error small" role="alert">{auth.error}</p>}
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

/**
 * The signed-in user's GitHub avatar (Privy build only: its CSP allows avatars.githubusercontent.com), or the drawn
 * avatar from the address when there is none or it fails to load.
 */
function AccountAvatar({ seed, src }: { seed: string; src?: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <Avatar seed={seed} />;
  return <img className="avatar avatar-img" src={src} alt="" width={34} height={34} referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}

/** Plain mode: every browser wallet wagmi discovered, by name. */
function WalletList() {
  const { auth } = useApp();
  return (
    <div className="wallet-list" role="group" aria-label="Browser wallets">
      {auth.browserWallets?.length ? auth.browserWallets.map((w) => (
        <button key={w.id} className="btn btn-sm wide" onClick={() => void auth.connectBrowserWallet(w.id)}>{w.name}</button>
      )) : <p className="small muted">No browser wallet found. Reading works without one.</p>}
    </div>
  );
}
