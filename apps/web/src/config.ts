import { DEPLOYMENTS } from "@wrackline/sdk";
/**
 * App-wide constants. Links, ids and numbers that more than one file needs live here, once.
 */

/**
 * The site around the app. The app is published at docs/moodboard/app/, next to landing/ and docs/, so links to the
 * landing page and the docs are RELATIVE and resolve on any host that serves that tree (GitHub Pages, a CDN, a local
 * server). Only GitHub stays absolute.
 */
export const SITE_BASE = "../";
export const LANDING_BASE = `${SITE_BASE}landing/`;
export const DOCS_BASE = `${SITE_BASE}docs/`;
export const docsUrl = (page = "index.html") => `${DOCS_BASE}${page}`;
export const landingUrl = (hash = "") => `${LANDING_BASE}index.html${hash ? `#${hash}` : ""}`;

/** The repository and the branch where the SDK, API, MCP and this app exist (design decision A4). */
export const REPO_URL = "https://github.com/Jaydearcadian/Wrackline";
export const BRANCH = "devtools-webapp";
export const repoUrl = (path = "") => (path ? `${REPO_URL}/blob/${BRANCH}/${path}` : `${REPO_URL}/tree/${BRANCH}`);

export const LINKS = {
  repo: REPO_URL,
  landing: landingUrl(),
  board: landingUrl("board"),
  docs: docsUrl(),
  evidence: docsUrl("evidence/post-audit.html"),
  evidenceMd: repoUrl("docs/EVIDENCE.md"),
  audit: repoUrl("docs/AUDIT.md"),
  sdk: docsUrl("build/sdk.html"),
  mcp: docsUrl("build/mcp.html"),
  api: docsUrl("build/api.html"),
  release: docsUrl("learn/release.html"),
  freeze: docsUrl("learn/freeze.html"),
  net: docsUrl("learn/net.html"),
  limits: docsUrl("learn/limits.html"),
  security: docsUrl("learn/security.html"),
} as const;

/** Base Sepolia faucets, as listed by Base. The app links to the list rather than to one faucet. */
export const FAUCETS = {
  baseSepolia: { label: "Base Sepolia faucets (list by Base)", url: "https://docs.base.org/base-chain/tools/network-faucets" },
} as const;

/**
 * WalletConnect (Reown) project id, compiled in at build time (VITE_WALLETCONNECT_PROJECT_ID). A public identifier,
 * not a secret: free from dashboard.reown.com. Without one the WalletConnect wallets are not offered (src/wallet/
 * wallets.ts) and the CSP stays without WalletConnect's origins.
 */
export const WALLETCONNECT_PROJECT_ID: string = (import.meta.env.VITE_WALLETCONNECT_PROJECT_ID ?? "").trim();

/**
 * First Base Sepolia block with the live gate's code: the receipt of its deploy transaction
 * (GATE_TX in deployments/release.env, 0x55c5a5fb…9697) is in block 67,410,466. No gate event is older, so log walks
 * start here.
 */
export const GATE_DEPLOYED_AT_BLOCK: bigint = DEPLOYMENTS.live.gateDeployedAtBlock;

/**
 * The pause before the board's one retry of a failed read (src/lib/monitor.ts). Public RPCs answer HTTP 429 in bursts;
 * a second read a moment later usually works. Mutable so tests can set it to 0 (test/setup.ts).
 */
export const RETRY = { delayMs: 3_000 };

/** Board refresh interval. */
export const MONITOR_INTERVAL_MS = 30_000;

/** What changed recently, for the sidebar card. Plain facts, newest first. */
export const WHATS_NEW = [
  "Every contract was redeployed after the internal audit (2026-12-04).",
  "No wallet yet? Create one with a passkey (Coinbase Smart Wallet).",
  "The docs site is up: guides, reference and the recorded runs.",
] as const;
