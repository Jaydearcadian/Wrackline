# @wrackline/web

The Wrackline in-app view: an Overview dashboard, the Release flow (lock a payout, follow it, release or reclaim it),
Freeze status, Net (read-only for now) and the recorded runs. Testnet only, not independently audited.

It is a static site. Reads go from the browser to public RPCs through `@wrackline/sdk`. Writes go through the visitor's
own wallet, after an in-browser simulation and a review. The theme is dark by default; the toggle in the top bar
switches to light and is shared with the landing and the docs (`wl-theme` in `localStorage`).

## Who holds the keys

- **Wrackline holds no keys and signs nothing on a server.** There is no server: this is a static page.
- **Coinbase Smart Wallet:** a passkey wallet in Coinbase's popup at keys.coinbase.com. Someone with no wallet signs up
  there and has one at once. It needs no app id. Coinbase Smart Wallet does not
  support Reactive Lasna, so REACT top-ups need a browser wallet.
- **A browser wallet:** found through EIP-6963 (each extension by its own name) or `window.ethereum`. The extension holds
  the key and shows every transaction.
- **WalletConnect wallets** (WalletConnect, MetaMask mobile, Rainbow) appear only in a build with
  `VITE_WALLETCONNECT_PROJECT_ID`.

The wallet layer is wagmi 2 with RainbowKit (`src/wallet/`). The connect widget is at the top right of the main panel.

## Run it

```bash
npm install && npm run build -w @wrackline/sdk   # from the repo root
npm run dev -w @wrackline/web                    # http://localhost:5173
npm run build -w @wrackline/web                  # static build in dist/ (base "./": works from any subpath)
npm run test -w @wrackline/web                   # jsdom tests, offline; WRACKLINE_LIVE=1 adds live renders (run one file at a time)
```

Real-browser smoke test (headless Chromium, a fake wallet that refuses to sign, axe-core on every route at 1440 and
390 px, CSP violations, served from `/docs/moodboard/app/`):

```bash
npx playwright-core install chromium-headless-shell
npm run smoke -w @wrackline/web -- dist <screenshot-dir>
```

## WalletConnect (optional)

Without a project id the app works with Coinbase Smart Wallet and browser wallets, and nothing that needs WalletConnect
is in the bundle's wallet list. To add WalletConnect wallets, create a project at Reown (WalletConnect) and build with
its id:

```bash
VITE_WALLETCONNECT_PROJECT_ID=... npm run build -w @wrackline/web
```

The id is a public identifier, not a secret; it is compiled into the bundle.

## Hosting and CSP

Serve `dist/` as static files. The build writes a Content-Security-Policy `<meta>` tag (`src/lib/rpc.ts`):

- **Default build:** `default-src 'none'`; scripts, styles and fonts from `'self'` only, nothing inline and no eval;
  `img-src 'self' data:` (RainbowKit's icons are bundled data URIs); `connect-src` is `'self'` plus the RPC origins in
  use (`'self'` because the Coinbase Smart Wallet SDK sends one HEAD request to the page's own URL); no frames, no
  workers.
- **With a WalletConnect project id:** the same, plus WalletConnect's relay, RPC, pulse and verify origins in
  `connect-src` and its verify iframes in `frame-src` (`WALLETCONNECT_CSP`).

RainbowKit runs with `theme={null}`, because its theme would inject an inline `<style>` that the CSP refuses; the app
sets the same CSS variables through the CSSOM instead. `dist/_headers` adds `frame-ancestors 'none'`,
`X-Frame-Options: DENY` and `Referrer-Policy: no-referrer` on hosts that read it; set them yourself elsewhere (a `<meta>`
policy cannot carry `frame-ancestors`, and the app refuses to render in a frame). `VITE_*` values are compiled into the
public bundle: never put a keyed RPC URL there. RPCs can be overridden with `VITE_WRACKLINE_RPC_SEPOLIA`,
`VITE_WRACKLINE_RPC_BASE_SEPOLIA` and `VITE_WRACKLINE_RPC_LASNA`.

## Layout

| Path | Purpose |
|---|---|
| `src/main.tsx` | frame check, the stored theme, then the wallet root |
| `src/wallet/root.tsx`, `wallets.ts`, `chains.ts` | wagmi config, RainbowKit's wallet list and chains, the theme variables for RainbowKit |
| `src/wallet/ops.ts` | the wallet checks on wagmi: switch chain, re-read account and chain before sending, send exactly the reviewed fields, compare the mined transaction |
| `src/components/TxRunner.tsx` | review (stale when inputs change), simulate in the browser, check gas funds, switch, send, poll and compare; retries check the earlier hash first |
| `src/App.tsx`, `components/Sidebar.tsx`, `CommandPalette.tsx`, `WalletWidget.tsx`, `Backdrop.tsx` | the shell: sidebar, top bar with the theme toggle and the wallet widget, palette, backdrop. No footer |
| `src/pages/Overview.tsx` | Home: the setup checklist (with one-click tUSD), the three uses, the live network |
| `src/pages/payouts/` | Create a payout, the live timeline and Make it happen, My payouts, the payout model |
| `src/pages/Playground.tsx`, `Help.tsx` | the public playground breaker; the words, keys and limits |
| `src/pages/release/` | the commitment card, the flow state machine, SDK snippets |
| `src/pages/Freeze.tsx`, `Net.tsx`, `Evidence.tsx` | status pages; guardian flows only for the guardian |
| `src/lib/gateLog.ts`, `data.tsx` | the gate's events since its deploy block, cached, walked in 200-block windows |
| `src/lib/rpc.ts` | RPC endpoints and the CSP built from them |
| `src/lib/harness.ts` | the demo-harness writes (TestUSD mint to yourself, at most 1,000,000 tUSD; metric emit, owner-only) |
| `src/lib/evidence.ts` | the recorded runs the Evidence page shows (the 2026-12-04 post-audit runs) |
| `DESIGN_DECISIONS.md` | design calls B1.. for the design system skill |

Full description: [`docs/DEVELOPERS.md`](../../docs/DEVELOPERS.md#web-app-appsweb).
