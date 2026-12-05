/**
 * RPC endpoints and the Content-Security-Policy built from them (W-09). Pure and dependency-free: `vite.config.ts`
 * imports it at build time to write the CSP into index.html, and the app imports it to create its clients, so the
 * policy's `connect-src` is exactly the set of endpoints the bundle talks to.
 *
 * Everything in VITE_* is compiled into the public bundle. Never put a keyed RPC URL there.
 */

/** The public endpoints, the same as the SDK's `CHAINS[*].defaultRpc` (test/security.test.ts checks they agree). */
export const DEFAULT_RPC = {
  sepolia: "https://ethereum-sepolia-rpc.publicnode.com",
  baseSepolia: "https://sepolia.base.org",
  lasna: "https://lasna-rpc.rnk.dev/",
} as const;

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

/** True if a URL carries a path or query beyond "/", the usual shape of a keyed provider URL. Used for a build warning. */
export function looksKeyed(raw: string): boolean {
  const u = new URL(raw);
  return u.search !== "" || (u.pathname !== "/" && u.pathname !== "");
}

/**
 * The policy for the static build. `connect-src` lists only the RPC origins in use. Scripts, styles and fonts come from
 * the app's own origin; nothing inline, no eval. Wallet extensions talk to the page through their own injected
 * scripts and window events, which `connect-src` does not govern.
 *
 * `frame-ancestors` is ignored in a <meta> policy, so framing is refused in two other ways: the hosting headers in
 * public/_headers (frame-ancestors 'none', X-Frame-Options DENY), and a check in main.tsx that refuses to render
 * inside a frame on hosts that cannot set headers.
 */
export function contentSecurityPolicy(env: Record<string, string | undefined>): string {
  const urls = rpcUrls(env);
  const origins = [...new Set((Object.keys(urls) as RpcChain[]).map((k) => checkRpcUrl(RPC_ENV[k], urls[k]).origin))];
  const privy = privyEnabled(env);
  return [
    "default-src 'none'",
    `script-src 'self'${privy ? ` ${PRIVY_CSP.script.join(" ")}` : ""}`,
    `style-src 'self'${privy ? ` ${PRIVY_CSP.style.join(" ")}` : ""}`,
    `img-src 'self' data:${privy ? ` ${PRIVY_CSP.img.join(" ")}` : ""}`,
    "font-src 'self'",
    `connect-src ${[...origins, ...(privy ? PRIVY_CSP.connect : [])].join(" ")}`,
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    privy ? `child-src ${PRIVY_CSP.child.join(" ")}` : "",
    `frame-src ${privy ? PRIVY_CSP.frame.join(" ") : "'none'"}`,
    "worker-src 'none'",
  ].filter(Boolean).join("; ");
}

/** True when the build has a Privy app id (VITE_PRIVY_APP_ID). Without one the Privy code is not in the bundle. */
export function privyEnabled(env: Record<string, string | undefined>): boolean {
  return !!env.VITE_PRIVY_APP_ID?.trim();
}

/**
 * What Privy needs, and only that, from Privy's CSP guide
 * (https://docs.privy.io/security/implementation-guide/content-security-policy, read 2026-12-04): the "required
 * domains" plus the items of its base policy. Added only to builds with a Privy app id; the no-Privy build keeps the
 * strict policy above. `frame-ancestors 'none'` stays in public/_headers (a <meta> policy cannot carry it).
 *  - script/frame challenges.cloudflare.com: Cloudflare Turnstile, used when bot protection is on in the Privy dashboard.
 *  - style 'unsafe-inline': Privy's modal injects its styles at runtime (styled-components).
 *  - img blob:: in Privy's base policy. avatars.githubusercontent.com: the signed-in user's GitHub avatar in the
 *    account card (the app's own use, not Privy's; the plain build has no avatar and no such origin).
 *  - child/frame auth.privy.io: the Privy iframe that holds the embedded wallet; verify.walletconnect.com/.org: the
 *    WalletConnect verify iframe and its fallback.
 *  - connect auth.privy.io: the Privy API; *.rpc.privy.systems: Privy's RPC for embedded wallets; relay.walletconnect
 *    .com/.org and explorer-api.walletconnect.com: WalletConnect; www.walletlink.org: Coinbase Wallet.
 */
export const PRIVY_CSP = {
  script: ["https://challenges.cloudflare.com"],
  style: ["'unsafe-inline'"],
  img: ["blob:", "https://avatars.githubusercontent.com"],
  child: ["https://auth.privy.io", "https://verify.walletconnect.com", "https://verify.walletconnect.org"],
  frame: ["https://auth.privy.io", "https://verify.walletconnect.com", "https://verify.walletconnect.org", "https://challenges.cloudflare.com"],
  connect: ["https://auth.privy.io", "wss://relay.walletconnect.com", "wss://relay.walletconnect.org", "wss://www.walletlink.org", "https://*.rpc.privy.systems", "https://explorer-api.walletconnect.com"],
} as const;
