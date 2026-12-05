# @wrackline/web

The Wrackline in-app view: an overview dashboard, the Release flow (lock a payout, follow it, release or reclaim it),
Freeze status, Net (read-only for now) and the recorded runs. Testnet, unaudited.

It is a static site. Reads go from the browser to public RPCs through `@wrackline/sdk`. Writes go through the
visitor's own wallet, after an in-browser simulation and a review.

## Who holds the keys

- **Wrackline holds no keys and signs nothing on a server.** There is no server: this is a static page.
- **Signed in with GitHub (Privy):** the wallet is a Privy embedded wallet. Privy manages its key; Privy describes its
  wallets as self-custodial. Privy's own confirmation screen appears after the app's review and simulation.
- **A browser wallet:** nothing changes. The extension holds the key and shows every transaction.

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
SMOKE_MODE=privy node scripts/browser-smoke.mjs <dist built with VITE_PRIVY_APP_ID> <dir>   # the Privy build's checks
```

## GitHub sign-in (Privy)

GitHub sign-in needs a **Privy app id**. Without one the app still works: it uses wagmi with browser wallets only
(EIP-6963 discovery) and says "GitHub sign-in is off in this build (no Privy app id)" in the account area.

1. Create an app at [dashboard.privy.io](https://dashboard.privy.io).
2. **Login methods:** enable **GitHub** (Socials) and **External wallets**. GitHub sign-in uses Privy's default GitHub
   credentials unless you add your own OAuth app there.
3. **Embedded wallets:** enable **EVM** embedded wallets. The app asks for one only for users without a wallet
   (`createOnLogin: "users-without-wallets"`).
4. **Allowed domains** (App settings → Domains): add `http://localhost:5173` for development and the hosting origin,
   `https://rawcdn.githack.com`. Add any other origin you serve the app from. Without it Privy refuses to start there.
5. Copy the **App ID** (and, if you use app clients, the **Client ID**) and build with them:

   ```bash
   VITE_PRIVY_APP_ID=cl... VITE_PRIVY_CLIENT_ID=client-... npm run build -w @wrackline/web
   ```

   Both are public identifiers, not secrets; they are compiled into the bundle.

The integration follows Privy's wagmi guide: `PrivyProvider > QueryClientProvider > WagmiProvider`, with `createConfig`
and `WagmiProvider` from `@privy-io/wagmi` (`src/wallet/privy.tsx`). Chains: Base Sepolia (default), Ethereum Sepolia
and Reactive Lasna. Privy is a separate chunk loaded only when the build has an app id; builds without one do not
contain it.

## Hosting and CSP

Serve `dist/` as static files. The build writes a Content-Security-Policy `<meta>` tag:

- **Without Privy:** `default-src 'none'`, scripts, styles and fonts from `'self'` only, `connect-src` only the three
  RPC origins in use, no frames, no workers.
- **With Privy:** the same, plus exactly what Privy's CSP guide lists: `child-src`/`frame-src` `https://auth.privy.io`
  and WalletConnect's verify iframes, `connect-src` `https://auth.privy.io`, WalletConnect's relays and explorer API,
  Coinbase's walletlink and `https://*.rpc.privy.systems`, Cloudflare Turnstile, `style-src 'unsafe-inline'` (Privy
  injects its styles) and `img-src blob:` (`src/lib/rpc.ts`, `PRIVY_CSP`).

`dist/_headers` adds `frame-ancestors 'none'`, `X-Frame-Options: DENY` and `Referrer-Policy: no-referrer` on hosts that
read it; set them yourself elsewhere (a `<meta>` policy cannot carry `frame-ancestors`, and the app refuses to render in
a frame). `VITE_*` values are compiled into the public bundle: never put a keyed RPC URL there.

## Layout

| Path | Purpose |
|---|---|
| `src/main.tsx` | frame check, then the Privy root (lazy chunk) or the plain wagmi root |
| `src/wallet/privy.tsx`, `plain.tsx`, `auth.tsx` | the two wallet roots and the sign-in state they share |
| `src/wallet/ops.ts` | the wallet checks on wagmi: switch chain, re-read account and chain before sending, send exactly the reviewed fields, compare the mined transaction |
| `src/components/TxRunner.tsx` | review (stale when inputs change), simulate in the browser, check gas funds, switch, send, poll and compare; retries check the earlier hash first |
| `src/App.tsx`, `components/Sidebar.tsx`, `CommandPalette.tsx`, `Account.tsx`, `Footer.tsx`, `Backdrop.tsx` | the shell |
| `src/pages/Overview.tsx` | metrics, the over-time chart, watchers, commitment states, about |
| `src/pages/release/` | Lock a payout, My commitments, Find a proof, the flow state machine, SDK snippets |
| `src/pages/Freeze.tsx`, `Net.tsx`, `Evidence.tsx` | status pages; guardian flows only for the guardian |
| `src/lib/gateLog.ts`, `data.tsx` | the gate's events since its deploy block, cached, walked in 200-block windows |
| `src/lib/rpc.ts` | RPC endpoints and the CSP built from them |
| `src/lib/harness.ts` | the demo-harness writes (test-token mint to yourself, capped; metric emit, owner-only) |
| `DESIGN_DECISIONS.md` | design calls B1.. for the design system skill |

Full description: [`docs/DEVELOPERS.md`](../../docs/DEVELOPERS.md#web-app-appsweb).
