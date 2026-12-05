# Recipes

## Add a landing section

1. Add the `<section class="box" id="…">` to `landing/index.html` in its place in the order (design system
   `pages.md`), with the `.tag` + `.head-row` head. One dark card at most.
2. Drawings go in `art.js` and are placed with `data-art`; behaviour goes in `landing.js`, or in `shared.js` if the
   docs or the moodboard need it too.
3. Give it a static state for Calm water and reduced motion. No inline script or style.
4. If the nav, the footer or a menu should point at it, add the link (`wiring.md`).
5. Run `check-tokens.mjs`, `verify-theme.mjs`, `verify-footer.mjs`; screenshot it at 1440 and 390 px
   (`shoot-landing.mjs`).

## Add a docs page

1. Write `docs/moodboard/docs/content/<section>/<page>.md` with front matter.
2. Add the slug to `NAV` in `build.mjs`, where it belongs in reading order.
3. Link it from the pages a reader comes from (`page:` links fail the build when broken, so prefer them).
4. `node docs/moodboard/docs/build.mjs`; commit the content and the outputs together.

## Add an app page

1. Add the path to `RoutePath` and `ROUTES` in `apps/web/src/routes.ts` (label, title, icon, group), the component to
   `PAGES` in `App.tsx`, and the item to the sidebar group where a visitor would look for it.
2. Start the page with `PageHead` (kicker, task title, a lede that says what the page is for), then one card per task.
   Plain words first; ids and hashes inside `Advanced`.
3. Reads: `useAsync(fn, deps, { intervalMs })`. Writes: a `TxRunner` whose `build` returns SDK prepared transactions;
   if a step needs tUSD, prepend `prepareMintTestUsdc` for the shortfall.
4. Add any new function the plain review should describe to `lib/plain.ts`, and any new contract to its `CONTRACTS`.
5. Add the route to `ROUTES` in `scripts/browser-smoke.mjs` (axe at 1440 and 390), and tests in `test/`.
6. Link to it from the Guide if it is a step a visitor should take.

## Add a write the relay doesn't allow yet

The SDK's relay allowlist (`packages/sdk/src/relay.ts`, `defaultRelayRules`) is the list of contracts and functions any
surface may send. Add the function there (or, for an app-only write, to `WEB_ONLY` in `apps/web/src/lib/harness.ts`),
with a test that it is allowed and that nothing broader is.

## After a contract redeploy

Follow "Where the chain data comes from" in `wiring.md`, then `publish.md`. Keep the old addresses in
`RETIRED_DEPLOYMENTS` so recorded evidence stays checkable.
