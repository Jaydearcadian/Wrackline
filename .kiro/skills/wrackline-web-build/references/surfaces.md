# How each surface is built

## Landing page (`docs/moodboard/landing/`)

| File | Job |
|---|---|
| `index.html` | All sections, top to bottom (the order is in the design system's `pages.md`). Static markup with `data-art="…"` placeholders that `art.js` fills, and a strict CSP `<meta>`. |
| `landing.js` | The page's behaviour: the drop-down nav (`dropNav()`), the live board and panel (reads Lasna and Base Sepolia through `ethCall` batches in `shared.js`), tabs, the evidence carousel, the FAQ accordion, the Run E story (`storyTimeline()`), the footer (`mountFooter()`), Calm water and the theme switch. |
| `landing.css` | Landing-only pieces. Everything shared is in `../styles.css`. |
| `scene.js` | The three.js hero beach, loaded only when `sceneAllowed()` and the hero is visible and the browser is idle (`idleAndVisible()`). `?scene=0` forces the static hero. |
| `../boot.js` | Runs in `<head>` before first paint: applies the stored theme (`wl-theme`) and Calm water (`wl-calm`), so there is no flash. |
| `../shared.js` | Code the landing, the moodboard and the docs build share: chain constants and addresses (first block), the board's watchers and recorded runs, motion helpers, Lenis, `dropNav()`, tabs, RPC batches, station cards, the status announcer, the Run E timeline, `footer()`, `themeButton()`. Pure functions where the docs build needs them in Node. |
| `../art.js` | Every drawing: the mark, Pip, icons, status dots, chain marks, hero tiles, the Run E stage. `data-art` attributes resolve here. |
| `../styles.css` | The three token blocks (synced with the design system's `assets/tokens.css`) and every shared component. |
| `../vendor/` | GSAP + ScrollTrigger, Lenis, minimal three.js, Geist fonts, marked (for the docs build). Pinned, with licences. |

Rules: scripts load at the end of `<body>` (`gsap`, `ScrollTrigger`, `lenis`, then `landing.js` as a module); no inline
script or style attribute is added (the CSP allows none); every animation has a static state for Calm water and
`prefers-reduced-motion`; live reads that fail show Unverified, never OK.

## Docs site (`docs/moodboard/docs/`)

`node docs/moodboard/docs/build.mjs` builds everything. It is deterministic (no clock, no network, sorted output).

- **Authored pages:** `content/<section>/<page>.md` with front matter (`title`, `kicker`, `description`, `sources`,
  optional `h1`, `nav`). Register a new page in the `NAV` list in `build.mjs` (sidebar order is prev/next order).
- **Generated pages:** the SDK reference (one page per module group in `SDK_PAGES`), MCP tools, API routes, errors,
  deployments, the changelog and the raw `evidence.sh` outputs. They are read with `git show <SOURCE.commit>:<path>`
  from the `devtools-webapp` branch, so the docs always describe one exact commit. Bump `SOURCE.commit` (and
  `git fetch origin devtools-webapp`) when the code changes.
- **Markdown extensions:** `page:` links (the build fails on a missing page or anchor), `src:` links (fails if the file
  is not in the commit), `tx:`/`addr:` explorer links, `[[chain:x]]` marks, `:::note|warning|critical`, `:::steps`,
  `:::tabs`, `<!-- gen:… -->` sections and `{{key}}` values derived from code.
- **Outputs:** an `.html` and a Markdown twin per page, `search-index.json`, `llms.txt`, `llms-full.txt`.
- **Chrome:** the nav (same drop-down as the landing; its CTA is "Open the app"), the search dialog (`docs.js`), the
  sidebar, prev/next, the shared footer (written in at build time from `footer()`).

## App (`apps/web/`, branch `devtools-webapp`)

React 19, Vite, wagmi 2, RainbowKit 2 and `@wrackline/sdk` (a workspace package). `npm run build` type-checks (`tsc`),
builds to `dist/` with `base: "./"`, and writes the CSP `<meta>` (connect-src from the RPC list; WalletConnect origins
only with `VITE_WALLETCONNECT_PROJECT_ID`).

| Path | Job |
|---|---|
| `src/main.tsx`, `src/wallet/` | wagmi + RainbowKit root (`root.tsx`), the wallet list (`wallets.ts`), chains, the send path (`ops.ts`). |
| `src/lib/context.tsx` | `useApp()`: read clients (public RPCs, `ccipRead: false`), the relay allowlist (`WEB_RULES`), the wallet account and connector. |
| `src/routes.ts`, `src/App.tsx` | Hash routes (`#/home`, `#/guide`, `#/payouts/new`, `#/payouts`, `#/freeze`, `#/net`, `#/evidence`, `#/help`) and aliases for old ones. Hash routing keeps the build a plain static site. |
| `src/components/` | Shell (Sidebar, WalletWidget, CommandPalette, Backdrop), `TxRunner` (the only way to write), `ui.tsx` (Card, Field, Select, Advanced, CodeCard, Addr chips), `art.tsx` (icons, pills, Pip). |
| `src/pages/` | `Overview.tsx` (Home), `Guide.tsx`, `payouts/` (model, NewPayout, PayoutLive with the Timeline and Make it happen, MyPayouts), `release/` (the commitment card and flow state machine), `Freeze.tsx` + `Playground.tsx`, `Net.tsx`, `Evidence.tsx`, `Help.tsx`. |
| `src/lib/` | `plain.ts` (a plain sentence for every prepared step), `harness.ts` (web-only writes and the tUSD mint rule), `setup.ts` (balances for the checklist and the guide), `gateLog.ts` (the gate's events, indexed in the browser), `useAsync.ts` (keyed, abortable, polling reads), `theme.ts`, `format.ts`. |
| `test/` | Vitest + Testing Library, with a fake wallet behind wagmi (`providers.tsx`). |
| `scripts/browser-smoke.mjs` | Playwright: every route at 1440 and 390 px with axe, a write that reaches a fake wallet only after simulation and review, the CSP, the wallet list without a fake wallet. `SMOKE_ROOT` runs it against the published tree. |

The write path, always: a page builds `PreparedTx[]` with the SDK (or `harness.ts`) → `TxRunner` shows plain sentences
→ "Simulate and send" checks the allowlist and simulates each step as the account → the wallet signs one step at a
time → each receipt is read back. A step that would revert is never sent.
