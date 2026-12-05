---
name: wrackline-design-system
description: Wrackline's design system and brand rules. Covers colour tokens and the "colour only as pops" rule, Geist typography with two-tone headlines, the floating dark pill nav, bento cards and dark cards, status pills with shaped dots, chain logos, Pip the sanderling mascot, the moonlit-beach hero scene, motion tokens, which animation library owns which job, microcopy and accessibility. Use when building, styling, reviewing or changing any Wrackline UI: the landing page, the docs site, the moodboard, the web app (apps/web), the pitch deck, social graphics, or when choosing colours, fonts, icons, animations or copy. Also use when the user approves or rejects a design decision, so the decision log stays current.
metadata:
  version: "1.0"
  status: "draft, refined as the landing page and app UI are finished"
---

# Wrackline design system

**One skill with two halves.** This half is the design system: tokens, brand, components, motion, page structure and
the decision log. Its companion, [`wrackline-web-build`](../wrackline-web-build/SKILL.md), is how the three surfaces
(landing, docs, app) are built, published and wired together. Read both before building a new page or surface; read
this one alone for a visual change, that one alone for a build or publishing change.

The design system is in progress. Its live reference is the moodboard and the landing prototype in the repo:

- `docs/moodboard/index.html` (draft v2), `docs/moodboard/landing/index.html` (landing prototype) and the docs site,
  `docs/moodboard/docs/` (built by `docs/build.mjs` from `docs/content/*.md`; `references/pages.md`, "Docs pages")
- `docs/moodboard/styles.css` (tokens and shared components), `docs/moodboard/landing/landing.css` (landing-only pieces)
- `docs/moodboard/art.js` (mark, Pip, icons, status dots, chain marks, hero tiles, `alpha()`, `pauseOffscreen()`)
- `docs/moodboard/shared.js` (code the pages share: addresses and chain constants, motion and Calm water, Lenis, the
  drop-down nav (`dropNav()`), nav highlight, tabs (`rove()`), RPC batches, station and summary cards, the board announcer, the Run E story, when to load a scene, and the site footer (`footer()`, a pure string the docs build also uses))
- `docs/moodboard/landing/landing.js` (live board, panel, carousel, tabs, FAQ) and `landing/scene.js` (the three.js beach)
- `docs/moodboard/vendor/` (GSAP, Lenis, minimal three.js, Geist fonts, and marked for the docs build, pinned, with licences) and `boot.js` (Calm water before paint)

Published for review at `https://rawcdn.githack.com/Jaydearcadian/Wrackline/<commit>/docs/moodboard/...` (branch `design-moodboard`).

## Read before you design

1. `assets/tokens.css`: the canonical tokens. Use them. Never hard-code a colour, radius, shadow, duration or easing.
2. `references/brand.md`: the concept, the five metaphors, voice and microcopy, the eight limits, logo, Pip and chain marks.
3. `references/components.md`: every component with its anatomy, states, interactions and keyboard contract.
4. `references/motion.md`: motion tokens, which library owns which job, the observed-fact rule, reduced motion, budgets.
5. `references/app-plan.md`: the app's behaviour (task-based flows, plain words, the timeline), approved and built.
   Read it before changing `apps/web`.
6. `references/pages.md`: the landing page and docs structure, the hero scene, its lazy loading and static fallback, where
   addresses live, vendoring, font loading, and the CSP and hosting headers.
7. `references/decisions.md`: what the user approved, rejected or left open. **It overrides everything else here.**

Read only the files the task needs. For a quick fix, the rules below may be enough.

## The non-negotiables

1. **Neutral surfaces, colour only as pops.** About 92% of a screen is greys. Vivid colour appears only on status dots,
   pills, glows, fills, the bead in the mark, the receipt beads, and big numbers **on dark**. On light surfaces, coloured
   text and numbers use the `-ink` variant (`--teal-ink`, not `--teal`: vivid teal on a light card is 2.1:1). White text
   on a red button uses `--red-ink`.
2. **Use colour by meaning, every time.** Red: freeze, critical, the bead. Green: release, ok, live, done. Teal: net.
   Amber: warning. Blue: pending, in transit, info. Grey: unknown.
3. **Status is never colour alone.** It is always a pill: a shaped dot plus a word. The shapes are: circle for ok,
   diamond for info and net, triangle for warning, blinking square for critical, dashed ring for unknown. A triangle
   icon means warning, so don't use one as a neutral label.
4. **Unknown is never healthy.** A read that failed shows Unverified (fog, dashed, no glow) and ranks worse than a
   warning. An overall status is the **worst** station (ok < info < warning < unknown < critical, as in the SDK's
   `monitorAll`), never OK because "something was read". Freshness names the chains that answered and the ones that didn't.
5. **Motion only advances on an observed fact.** A cross-chain leg stays dashed until the destination state is read
   back. Reactive Network gives no delivery acknowledgement, and the UI never pretends it does.
6. **One sans family.** Geist, weight 500 for display with tight tracking (−0.045em to −0.055em). Headlines are two-tone:
   a grey first line and an ink second line. `--ink3` is for **large text only** (≥24 px, or ≥18.66 px bold): the grey
   headline line and big-number "–". Field labels, units, captions, code comments, struck-through copy and tiny labels
   use `--ink2` (6:1). Use Geist Mono only for hashes, addresses and amounts in code-like contexts.
7. **At most one dark card per view.** A view is one section: a `.box` container, the hero frame or the pinned story.
   The dark card holds the main proof or the summary; everything else in that section is light. The hero scene, the
   story stage, code blocks and the nav are imagery or chrome, not cards (decision A1).
8. **Pills everywhere you click.** Buttons, the nav, tabs, status and chips are fully rounded. Cards use 18–24 px radii,
   section containers 30 px.
9. **Real data or nothing.** Every number is read live or comes from `docs/EVIDENCE.md` with its hash. Label recorded and
   demo figures as such. Every link goes to the branch or commit where the claim is true (today: `devtools-webapp` for
   the SDK, API, MCP, skill and `deploy.sh`, decision A4). Counts (tools, routes, runs, limits) are derived from the
   code, not typed from memory.
10. **Chain marks are official and unmodified.** Each is shown on a white disc, never recoloured. Sources and usage rules:
    `docs/moodboard/assets/logos/SOURCES.md`. Use `chainLogo(key, size)` from `art.js`.
11. **Pip never appears next to an action.** Keep Pip away from freeze confirmations, hold-to-confirm, irreversible
    actions, wallet prompts and errors about the user's own transaction. On a board card Pip shows the watcher's state,
    asleep beside Critical included: that is the silent failure (decision A2). Pip never speaks.
12. **Calm water.** Respect `prefers-reduced-motion` and the in-page Calm water toggle. Information never depends on
    animation, and safety timings (the 1.2 s hold) never depend on it either.

## Workflow

1. Check `references/decisions.md` for anything that changes the defaults.
2. Build with the tokens and the components in `docs/moodboard/styles.css`, `art.js` and `shared.js`. Extend them;
   don't fork them. Code both pages need goes in `shared.js`; an address or chain constant goes only in its first block.
   No CDN: third-party code goes in `vendor/` (`references/pages.md`). No inline `<script>` or `on…=""`: the CSP blocks
   them. Values from a chain reach the DOM as text (`h()`, `textContent`). Read `motion.calm` when animating, and
   subscribe long-lived motion to `motion.onChange`.
   Scripts take colours from `C` in `art.js` (`alpha(C.teal, .35)` for an alpha); CSS derives tints with
   `color-mix(in srgb, var(--token) N%, transparent)`.
3. Run `node .kiro/skills/wrackline-design-system/scripts/check-tokens.mjs`. It fails if `styles.css` and
   `assets/tokens.css` drift apart, or if any hex, `rgb()`, `rgba()` or `hsl()` colour appears outside `:root` in
   `docs/moodboard/**/*.{css,js,html}`. Exempt: `art.js`, `assets/logos/`, `vendor/`, the archived `v1/`, inline `<svg>`
   art, GLSL strings, and lines marked `tokens-allow: <reason>`. CI runs it (`.github/workflows/design-tokens.yml`); run
   it before every commit too.
4. Render the page in a headless browser (Playwright with Chromium; SwiftShader is enough for WebGL), serving
   `docs/moodboard` from a local static server that the script starts and stops. Look at it at 1440×900 and 390×844, with
   and without `?scene=0`, and check:
   - no console errors, and no horizontal overflow on mobile;
   - fonts loaded (Geist, Geist Mono), and WebGL up where it's used;
   - `?scene=0`: no pins or Pip stacked in a corner, and the static receipts row is shown;
   - axe-core (WCAG 2.2 AA tags) reports no violations (inject it through the DevTools protocol, e.g. Playwright's
     `page.evaluate(source)`: `addScriptTag` is an inline script, which the CSP blocks);
   - no CSP violations (`securitypolicyviolation` events);
   - a keyboard pass: nav drop-downs, tabs, FAQ, carousel, pins, the panel's select, hold-to-confirm, and a full Tab and
     Shift+Tab walk with no focused element under the nav or the Calm water button;
   - CLS with the font files held back (≤ 0.05), and three.js not requested with `?scene=0` or reduced motion.
5. Publish by pushing the branch. Give the user the pinned `rawcdn.githack.com/.../<commit>/...` link: the branch link
   on `raw.githack.com` is cached and can serve an old version for minutes.

## Keeping this skill current

This skill is meant to be refined until the landing page and the app UI are finished.

- **When the user approves, rejects or changes something:** record it in `references/decisions.md` with a new, unique
  ID, the date and their words. Then update the rule it affects here, or in the reference file that covers it. Bump
  `version` above.
- **When you decide something yourself:** log it the same way with status `default`, so the user can overrule it.
- **When a token changes:** change `assets/tokens.css` and `docs/moodboard/styles.css` together, then run the check.
- **When a new component is built:** add its anatomy, states, interactions and keyboard contract to `components.md`.
- **When code changes a timing or a path written here:** fix the skill in the same change. Code comments point at the
  skill instead of restating numbers.
- Keep this file under about 150 lines. Detail belongs in `references/`.

## Before you report a UI change as done

- [ ] `check-tokens.mjs` passes: no colour literals outside `:root`, except official chain marks and art in `art.js`.
- [ ] Every status shows a shaped dot plus a word. Unknown is never styled as OK, and an overall status is the worst one.
- [ ] Contrast: body and small text meet 4.5:1; `--ink3` only at 24 px or larger; `-ink` pops for coloured text on light.
- [ ] Keyboard: everything interactive is focusable in a sensible order, the focus ring is visible (`--blue` on light,
      `--on-dark` on dark), and hover-only information also appears on focus.
- [ ] Reduced motion: the page is complete and correct with Calm water on, switching it live works both ways, and holds
      still take 1.2 s.
- [ ] Without WebGL (`?scene=0`) the hero still makes sense.
- [ ] Numbers are live reads or labelled recorded figures with hashes; links point where the claim is true.
- [ ] Rendered and inspected at desktop and phone sizes; axe, CSP and the keyboard pass done.
- [ ] No CDN, no inline script, no address outside `shared.js`.
