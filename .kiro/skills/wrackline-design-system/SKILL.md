---
name: wrackline-design-system
description: Wrackline's design system and brand rules. Covers colour tokens and the "colour only as pops" rule, Geist typography with two-tone headlines, the floating dark pill nav, bento cards and dark cards, status pills with shaped dots, chain logos, Pip the sanderling mascot, the moonlit-beach hero scene, motion tokens, which animation library owns which job, microcopy and accessibility. Use when building, styling, reviewing or changing any Wrackline UI: the landing page, the moodboard, the web app (apps/web), the pitch deck, social graphics, or when choosing colours, fonts, icons, animations or copy. Also use when the user approves or rejects a design decision, so the decision log stays current.
metadata:
  version: "0.3"
  status: "draft, refined as the landing page and app UI are finished"
---

# Wrackline design system

The design system is in progress. Its live reference is the moodboard and the landing prototype in the repo:

- `docs/moodboard/index.html` (draft v2) and `docs/moodboard/landing/index.html` (landing prototype)
- `docs/moodboard/styles.css` (tokens and shared components), `docs/moodboard/art.js` (mark, Pip, icons, status, chain marks)
- `docs/moodboard/landing/scene.js` (the hero's three.js beach)

Published for review at `https://rawcdn.githack.com/Jaydearcadian/Wrackline/<commit>/docs/moodboard/...` (branch `design-moodboard`).

## Read before you design

1. `assets/tokens.css`: the canonical tokens. Use them. Never hard-code a colour, radius, shadow, duration or easing.
2. `references/brand.md`: the concept, the five metaphors, voice and microcopy, logo, Pip and chain-mark rules.
3. `references/components.md`: every component with its anatomy, states and interactions.
4. `references/motion.md`: motion tokens, which library owns which job, the observed-fact rule, reduced motion, budgets.
5. `references/pages.md`: the landing page structure and the hero scene specification.
6. `references/decisions.md`: what the user approved, rejected or left open. **It overrides everything else here.**

Read only the files the task needs. For a quick fix, the rules below may be enough.

## The non-negotiables

1. **Neutral surfaces, colour only as pops.** About 92% of a screen is greys. Vivid colour appears only on status dots,
   pills, big numbers, glows, the bead in the mark, and the receipt beads. Small coloured text uses the `-ink` variant.
2. **Use colour by meaning, every time.** Red: freeze, critical, the bead. Green: release, ok, live, done. Teal: net.
   Amber: warning. Blue: pending, in transit, info. Grey: unknown.
3. **Status is never colour alone.** It is always a pill: a shaped dot plus a word. The shapes are: circle for ok,
   diamond for info and net, triangle for warning, blinking square for critical, dashed ring for unknown.
4. **Unknown is never healthy.** A read that failed shows Unverified (fog, dashed, no glow) and ranks worse than a
   warning. Never default a failed read to OK, and never invent a number.
5. **Motion only advances on an observed fact.** A cross-chain leg stays dashed until the destination state is read
   back. Reactive Network gives no delivery acknowledgement, and the UI never pretends it does.
6. **One sans family.** Geist, weight 500 for display with tight tracking (−0.045em to −0.055em). Headlines are two-tone:
   a grey first line (`--ink3`, large text only) and an ink second line. Use Geist Mono only for hashes, addresses and
   amounts in code-like contexts.
7. **One dark card per view.** It holds the main proof or the summary. Everything else is light.
8. **Pills everywhere you click.** Buttons, the nav, tabs, status and chips are fully rounded. Cards use 18–24 px radii,
   section containers 30 px.
9. **Real data or nothing.** Every number is read live or comes from `docs/EVIDENCE.md` with its hash. Label recorded
   figures as recorded.
10. **Chain marks are official and unmodified.** Each is shown on a white disc, never recoloured. Sources and usage rules:
    `docs/moodboard/assets/logos/SOURCES.md`. Use `chainLogo(key, size)` from `art.js`.
11. **Pip never appears next to danger.** Keep Pip away from freeze confirmations, irreversible actions and critical
    errors. Pip never speaks.
12. **Calm water.** Respect `prefers-reduced-motion` and the in-page Calm water toggle. Information never depends on
    animation.

## Workflow

1. Check `references/decisions.md` for anything that changes the defaults.
2. Build with the tokens and the components in `docs/moodboard/styles.css` and `art.js`. Extend them; don't fork them.
3. Render the page in headless Chromium and look at it at 1440×900 and 390×844 before reporting. The sandbox tooling in
   `/projects/sandbox/.tools/pw/` (playwright-core with a downloaded headless Chromium) works for this. Check:
   - no console errors;
   - fonts loaded (Geist, Geist Mono);
   - WebGL up where it's used;
   - no horizontal overflow on mobile.
4. Run `node .kiro/skills/wrackline-design-system/scripts/check-tokens.mjs`. It fails if `docs/moodboard/styles.css` and
   `assets/tokens.css` have drifted apart.
5. Publish by pushing the branch. Give the user the pinned `rawcdn.githack.com/.../<commit>/...` link: the branch link
   on `raw.githack.com` is cached and can serve an old version for minutes.

## Keeping this skill current

This skill is meant to be refined until the landing page and the app UI are finished.

- **When the user approves, rejects or changes something:** record it in `references/decisions.md` with the date and
  their words. Then update the rule it affects here, or in the reference file that covers it. Bump `version` above.
- **When a token changes:** change `assets/tokens.css` and `docs/moodboard/styles.css` together, then run the check
  script.
- **When a new component is built:** add its anatomy, states and interactions to `references/components.md`.
- Keep this file under about 150 lines. Detail belongs in `references/`.

## Before you report a UI change as done

- [ ] Only tokens: no new hex values outside `tokens.css`, except official chain marks and SVG art inside `art.js`.
- [ ] Every status shows a shaped dot plus a word. Unknown is never styled as OK.
- [ ] Contrast: body text meets 4.5:1, and the grey headline line is used only at 24 px or larger.
- [ ] Keyboard: everything interactive is focusable, the focus ring is visible, and hover-only information also appears on focus.
- [ ] Reduced motion: the page is complete and correct with Calm water on.
- [ ] Numbers are live reads or labelled recorded figures with hashes.
- [ ] Rendered and inspected at desktop and phone sizes.
