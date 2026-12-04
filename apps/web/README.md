# @wrackline/web

The Wrackline web app: a monitoring board, plus read and write pages for release, freeze and net. Testnet, unaudited.

It is a static site. Reads go from the browser to public RPCs through `@wrackline/sdk`. Writes go through the visitor's
own EIP-1193 wallet after an in-browser simulation. No server, no key.

```bash
npm install && npm run build -w @wrackline/sdk   # from the repo root
npm run dev -w @wrackline/web                    # local dev server
npm run build -w @wrackline/web                  # static build in dist/
npm run test -w @wrackline/web                   # jsdom tests; WRACKLINE_LIVE=1 adds the live page renders

# Real-browser smoke test (headless Chromium, fake wallet that never sends). It also checks the CSP and runs axe-core
# on every page; axe-core is resolved next to the script, or set AXE_CORE_PATH=/path/to/axe.min.js.
npx playwright-core install chromium-headless-shell
npm run smoke -w @wrackline/web
```

Hosting: serve `dist/` as static files. The build writes a Content-Security-Policy `<meta>` tag (only the three RPC
origins in `connect-src`); `dist/_headers` adds `frame-ancestors 'none'`, `X-Frame-Options: DENY` and
`Referrer-Policy: no-referrer` on hosts that read it. On other hosts set those headers yourself. `VITE_*` values are
compiled into the public bundle: never put a keyed RPC URL there.

| Path | Purpose |
|---|---|
| `src/pages/Monitor.tsx` | the board: `monitorAll` every 30 s; an unread component shows as Unverified, never OK |
| `src/pages/Release.tsx`, `Freeze.tsx`, `Net.tsx` | read views and write forms for each use |
| `src/components/TxRunner.tsx` | review, simulate, switch chain, wallet send, poll receipt; stops at the first failure |
| `src/lib/wallet.ts` | the EIP-1193 calls, EIP-6963 wallet discovery, and adding Reactive Lasna to a wallet |
| `src/lib/rpc.ts` | the RPC endpoints and the Content-Security-Policy built from them (used by `vite.config.ts`) |
| `src/lib/useAsync.ts` | reads keyed by their inputs: after a stack or account switch the old data is never returned |
| `src/lib/harness.ts` | the two demo-harness writes this app adds (test-token mint to yourself, capped; metric emit) |
| `src/styles.css` | functional defaults; restyle freely |

Full description: [`docs/DEVELOPERS.md`](../../docs/DEVELOPERS.md#web-app-appsweb).
