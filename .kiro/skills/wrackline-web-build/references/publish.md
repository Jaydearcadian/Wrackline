# Publish and check

## The checks

Run the ones for the surfaces you touched. All are read-only.

| Check | Command | Covers |
|---|---|---|
| Token sync and no colour literals | `node .kiro/skills/wrackline-design-system/scripts/check-tokens.mjs` | landing, docs, moodboard (the published `app/` is skipped: it has its own styles) |
| Themes | `node .kiro/skills/wrackline-web-build/scripts/verify-theme.mjs` | every site page in dark and light at 1440 and 390 px: no flash, persistence, CSP, overflow, axe, nav fit 861 to 1100 px |
| Footer and nav | `node .kiro/skills/wrackline-web-build/scripts/verify-footer.mjs` | footer links, nav menus by mouse and keyboard, motion and reduced motion |
| App unit tests | `cd apps/web && npx vitest run` | pages, the write path, the safety rules |
| App browser smoke | `cd apps/web && npm run build && node scripts/browser-smoke.mjs dist` (add `SMOKE_ROOT=<repo with docs/moodboard>` for the published copy) | every route with axe at 1440 and 390, a guarded write, the CSP, the wallet list |
| Docs build | `node docs/moodboard/docs/build.mjs` | broken `page:` and `src:` links fail the build |
| Screenshots | `node .kiro/skills/wrackline-web-build/scripts/shoot-landing.mjs <repo> <out.png> <selector> [width] [scroll]` and `shoot-app.mjs <apps/web/dist> <outdir> [routes] [width]` | look at what you built |

The Playwright scripts need `playwright-core` (and `axe-core` for the verify scripts) installed where Node can
resolve them, a Chromium (`PLAYWRIGHT_BROWSERS_PATH`), and `AXE_CORE_PATH` if axe is not in `node_modules`.

## Republish

1. **App:** in `devtools-webapp`, `cd apps/web && npm run build`, run the smoke test, commit and push. Then in
   `design-moodboard`: replace `docs/moodboard/app/` with `apps/web/dist/`, delete `*.map`, and run the smoke test with
   `SMOKE_ROOT` against the tree.
2. **Docs:** set `SOURCE.commit` in `build.mjs` to the `devtools-webapp` commit the generated pages should describe,
   `git fetch origin devtools-webapp`, run the build, commit the outputs.
3. **Landing:** edit, check, commit.
4. Push `design-moodboard`, then check the pinned URLs answer 200:
   `https://rawcdn.githack.com/Jaydearcadian/Wrackline/<commit>/docs/moodboard/{landing,docs,app}/index.html`
   (githack shows a one-time "Open the page" notice before HTML).
