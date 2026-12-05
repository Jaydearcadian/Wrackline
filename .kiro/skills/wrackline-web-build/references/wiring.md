# How the surfaces are wired together

## Link map

Every cross-surface link is relative, because the three surfaces sit side by side under `docs/moodboard/`.

| From | To | Where | Href |
|---|---|---|---|
| Landing | App | nav pill, live panel button, close section ("Open the app"); footer button and quick link | `../app/index.html#/home` |
| Landing | Docs | nav Docs, Developers menu, footer | `../docs/index.html`, `../docs/<page>.html` |
| Landing | Docs guide | close section ("Read the guide"), footer Guide | `../docs/get-started/try-it.html` |
| Docs | App | nav pill ("Open the app"), footer, Try the live stack, Use the app end to end | `${mb}app/index.html#/home` (`mb` is the page's path to `docs/moodboard/`) |
| Docs | Landing | logo, footer quick links (Board) | `${mb}landing/index.html` |
| App | Landing | sidebar **Website**, palette "Open the landing page" | `LINKS.landing` = `../landing/index.html` |
| App | Docs | sidebar Docs (new tab), Help, palette | `LINKS.docs` = `../docs/index.html` |
| App | GitHub | links to code and evidence | `REPO_URL` (absolute) |
| Inside the app | Guide → each page; Home → Guide; use cards → pages | `href("payouts/new")` etc. (`routes.ts`) |

When you add a page, add the link **both ways** where a visitor would look for it, and keep the app's `LINKS` in
`apps/web/src/config.ts` and the footer's links in `footer()` as the only places those URLs are written.

## Shared code

| Piece | Lives in | Used by |
|---|---|---|
| Tokens (three blocks: theme-independent, dark, light) | design system `assets/tokens.css` → `docs/moodboard/styles.css` and `apps/web/src/tokens.css` | all three |
| Theme | `boot.js` (site) and `apps/web/public/theme-init.js` (app) apply `wl-theme` before paint; `themeButton()` / `ThemeToggle` | all three |
| Footer | `footer()` in `shared.js` | landing (`mountFooter`), docs (written at build time); not the app (P7) |
| Nav drop-down | `dropNav()` in `shared.js` | landing, docs |
| Drawings | `art.js` (site), `apps/web/src/components/art.tsx` (app) | |
| Plain step sentences | `apps/web/src/lib/plain.ts` | the app's transaction runner |

## Where the chain data comes from

| Data | Source of truth | Read by |
|---|---|---|
| Contract addresses | `packages/sdk/src/deployments.ts` (`DEPLOYMENTS`, `RETIRED_DEPLOYMENTS`), recorded from `deployments/*.env` | app (imports the SDK), docs (generated Deployments page) |
| The board's watchers | first block of `docs/moodboard/shared.js` (`WATCHERS`) | landing board |
| Recorded runs | `docs/EVIDENCE.md`, `deployments/campaign.jsonl` → `docs/evidence/native/SUMMARY.md` | docs evidence pages, `RUNS` in `shared.js` (landing carousel), `apps/web/src/lib/evidence.ts` (app Proofs) |
| Limits | `packages/sdk/src/limits.ts` (`LIMITS`) | app Help, docs Limits (generated), the landing's nine cards (by hand) |
| Tool and route counts | MCP `TOOLS`, API `openapi.json` | docs (generated), landing tool cards (by hand) |

After a redeploy the order is: SDK `DEPLOYMENTS` → rebuild the app → `shared.js` `WATCHERS` → docs `SOURCE.commit` →
rebuild the docs → republish (`publish.md`).
