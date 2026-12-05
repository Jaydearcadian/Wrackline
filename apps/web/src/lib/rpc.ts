/**
 * RPC endpoints and the Content-Security-Policy built from them (W-09). Pure and dependency-free: `vite.config.ts`
 * imports it at build time to write the CSP into index.html, and the app imports it to create its clients, so the
 * policy's `connect-src` is exactly the set of endpoints the bundle talks to.
 *
 * Everything in VITE_* is compiled into the public bundle. Never put a keyed RPC URL there.
 */

/**
 * The public endpoints. Sepolia and Lasna are the SDK's `CHAINS[*].defaultRpc`. Base Sepolia differs on purpose: the
 * SDK's default (sepolia.base.org) answers 429 to the board's batched first read in a browser and allows only 200 blocks
 * per eth_getLogs, so the app reads from PublicNode (10,000-block log ranges) and falls back to sepolia.base.org.
 */
export const DEFAULT_RPC = {
  sepolia: "https://ethereum-sepolia-rpc.publicnode.com",
  baseSepolia: "https://base-sepolia-rpc.publicnode.com",
  lasna: "https://lasna-rpc.rnk.dev/",
} as const;

/** Used after the default when it fails, only when no VITE_* override is set for that chain. */
export const FALLBACK_RPC: Partial<Record<keyof typeof DEFAULT_RPC, string[]>> = { baseSepolia: ["https://sepolia.base.org"] };

/** Blocks per eth_getLogs the endpoint accepts. PublicNode's Base Sepolia takes 10,000; sepolia.base.org takes 200. */
export function logRangeFor(url: string): bigint {
  return new URL(url).hostname === "base-sepolia-rpc.publicnode.com" ? 9_000n : 200n;
}

export type RpcChain = keyof typeof DEFAULT_RPC;

export const RPC_ENV: Record<RpcChain, string> = {
  sepolia: "VITE_WRACKLINE_RPC_SEPOLIA",
  baseSepolia: "VITE_WRACKLINE_RPC_BASE_SEPOLIA",
  lasna: "VITE_WRACKLINE_RPC_LASNA",
};

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** An RPC URL the app may use: https, or http on loopback (a local anvil); no user or password in it. Throws otherwise. */
export function checkRpcUrl(name: string, raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error(`${name}: not a URL`);
  }
  if (u.username || u.password) throw new Error(`${name}: must not contain a user or password`);
  if (!(u.protocol === "https:" || (u.protocol === "http:" && LOOPBACK.has(u.hostname)))) {
    throw new Error(`${name}: must be https (or http on 127.0.0.1/localhost), got ${u.protocol}`);
  }
  return u;
}

/** The RPC URL per chain: the VITE_* override if set, else the public default. */
export function rpcUrls(env: Record<string, string | undefined>): Record<RpcChain, string> {
  const pick = (k: RpcChain) => {
    const v = env[RPC_ENV[k]]?.trim();
    return v ? v : DEFAULT_RPC[k];
  };
  return { sepolia: pick("sepolia"), baseSepolia: pick("baseSepolia"), lasna: pick("lasna") };
}

/** Every URL tried for a chain: the chosen one, then the fallbacks when the chain uses the public default. */
export function rpcChain(env: Record<string, string | undefined>, k: RpcChain): string[] {
  const u = rpcUrls(env)[k];
  return u === DEFAULT_RPC[k] ? [u, ...(FALLBACK_RPC[k] ?? [])] : [u];
}

/** True if a URL carries a path or query beyond "/", the usual shape of a keyed provider URL. Used for a build warning. */
export function looksKeyed(raw: string): boolean {
  const u = new URL(raw);
  return u.search !== "" || (u.pathname !== "/" && u.pathname !== "");
}

/**
 * The policy for the static build. `connect-src` lists only the RPC origins in use, plus the page's own origin
 * (`'self'`): the Coinbase Smart Wallet SDK sends one HEAD request to the page's own URL to read its
 * Cross-Origin-Opener-Policy before it opens its popup. Scripts, styles and fonts come from the app's own origin;
 * nothing inline, no eval. Wallet extensions talk to the page through their own injected scripts and window events,
 * which `connect-src` does not govern; Coinbase Smart Wallet is a popup window at keys.coinbase.com that talks to the
 * page with postMessage, which no CSP directive governs either. RainbowKit's wallet and chain icons are bundled data:
 * URIs, so `img-src 'self' data:` covers them.
 *
 * Only a build with a WalletConnect project id adds WalletConnect's origins (WALLETCONNECT_CSP); the build without
 * one stays as strict as above.
 *
 * `frame-ancestors` is ignored in a <meta> policy, so framing is refused in two other ways: the hosting headers in
 * public/_headers (frame-ancestors 'none', X-Frame-Options DENY), and a check in main.tsx that refuses to render
 * inside a frame on hosts that cannot set headers.
 */
export function contentSecurityPolicy(env: Record<string, string | undefined>): string {
  const urls = rpcUrls(env);
  const origins = [...new Set((Object.keys(urls) as RpcChain[]).flatMap((k) => rpcChain(env, k).map((u) => checkRpcUrl(RPC_ENV[k], u).origin)))];
  const wc = walletConnectEnabled(env);
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self' ${[...origins, ...(wc ? WALLETCONNECT_CSP.connect : [])].join(" ")}`,
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    `frame-src ${wc ? WALLETCONNECT_CSP.frame.join(" ") : "'none'"}`,
    "worker-src 'none'",
  ].join("; ");
}

/** True when the build has a WalletConnect (Reown) project id (VITE_WALLETCONNECT_PROJECT_ID). */
export function walletConnectEnabled(env: Record<string, string | undefined>): boolean {
  return !!env.VITE_WALLETCONNECT_PROJECT_ID?.trim();
}

/**
 * What WalletConnect needs, and only that, for the wallets RainbowKit connects through it (WalletConnect, MetaMask
 * mobile, Rainbow). From Reown's CSP guide (https://docs.reown.com/advanced/security/content-security-policy, read
 * 2026-12-05), limited to the services the WalletConnect provider in this bundle calls (no AppKit modal, no social
 * login, no Notify/Push):
 *  - connect wss://relay.walletconnect.org (and .com): the relay that carries the encrypted session;
 *    rpc.walletconnect.org: the provider's RPC proxy; pulse.walletconnect.org: the SDK's event reporting;
 *    verify.walletconnect.org: the Verify API's public key.
 *  - frame verify.walletconnect.org (and .com): the Verify iframe that attests the page's origin to the wallet.
 */
export const WALLETCONNECT_CSP = {
  connect: ["wss://relay.walletconnect.org", "wss://relay.walletconnect.com", "https://rpc.walletconnect.org", "https://pulse.walletconnect.org", "https://verify.walletconnect.org"],
  frame: ["https://verify.walletconnect.org", "https://verify.walletconnect.com"],
} as const;
