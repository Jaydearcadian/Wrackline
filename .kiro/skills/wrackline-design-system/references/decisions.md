# Decision log

The user's decisions override every other file in this skill. Add new entries at the top, with the date and the user's
own words where possible. Every row has its own ID; never reuse one. Prefixes: B brand, D moodboard decisions (D1–D12 on
the moodboard's "Your call" list), V visual direction, H hero, N nav, L landing sections, P product and docs, A audit
fixes.

Status values:
- **approved:** the user said yes.
- **directed:** the user asked for it.
- **default:** proposed and not objected to.
- **open:** waiting for an answer.

## 2026-12-04 (audit close-out: F-12, F-13, F-17, F-18, F-25, F-26, F-31, F-34)

The agent made these calls while closing the remaining audit findings. They are `default` until the user says otherwise.

| # | Decision | Status | Notes |
|---|---|---|---|
| A9 | Vendor all third-party code into `docs/moodboard/vendor/` (GSAP 3.15.1, ScrollTrigger, Lenis 1.3.30, a minimal three.js 0.187.0 build, Geist and Geist Mono) with licences and sha384s, instead of CDN tags with SRI or an import map | default | F-12. Works offline, removes jsDelivr and Google Fonts from the trust chain and from visitors' IP trail (F-16), and makes `script-src 'self'` possible. GSAP's licence is the GSAP Standard "no charge" licence, not an OSI licence; vendoring keeps its notices, as it requires |
| A10 | Each page has a CSP `<meta>` (`default-src 'self'`, `script-src 'self'`, `connect-src` only the two public RPCs on the landing and `'none'` on the moodboard) and `referrer: no-referrer`. `style-src` keeps `'unsafe-inline'` for `style=""` attributes. The inline head script moved to `boot.js`; the panel became a `<section>` | default | F-13. `frame-ancestors`, HSTS and the other headers need a real host; they are listed in `pages.md` |
| A11 | The hero scene (and the moodboard's water) loads after the load event, only in view and when idle, and **not at all** with `?scene=0`, Calm water, reduced motion, Save-Data or no WebGL; those get the static hero with the receipts row | default | F-17. Before, reduced motion still downloaded three.js to render one still frame. A scene already running when Calm water switches on freezes on its last frame |
| A12 | Geist is self-hosted (Google Fonts' latin and latin-ext subsets), `geist-latin.woff2` is preloaded, and `--sans` gains a size-adjusted `"Geist Fallback"` face (`local("Arial")`/Liberation Sans) before the system fonts. Hero widths use `em`, not `ch` | default | F-18. A second face for Noto Sans was tried and dropped: `local()` picks one weight, so medium text came out narrower and the swap moved more |
| A13 | `docs/moodboard/shared.js` is the one home for addresses, chain constants, selectors and recorded runs, and for the code both pages share. HTML shows addresses through `data-addr` | default | F-34 and the redeploy: the integrator edits one block. The CSP's `connect-src` repeats the RPC origins and must change with them |
| A14 | The Calm water toggle applies at once, without a reload, and the OS reduced-motion setting is followed live | default | F-34. Was: the toggle reloaded the page, and the OS setting was read once at load |
| A15 | The board has one polite live region (`role="status"`) that speaks only when a station's or the overall status changes; it is silent on the first read | default | F-25. Announcing the first read would repeat the visible board on every page load |
| A16 | `scroll-padding-top: 96px` and `scroll-padding-bottom: 72px` on `html` replace the sections' `scroll-margin-top: 90px`; Lenis's anchor offset is −96 px to match | default | F-26 |
| A17 | `check-tokens.mjs` runs in CI (`.github/workflows/design-tokens.yml`, actions pinned by commit SHA, `contents: read`) on changes to `docs/moodboard/**` or the skill. It skips `vendor/` | default | |
| A18 | Copy: the release diagram's line says what is drawn ("Drawn from Run 1 (Cleara on Sepolia). Run 2 did the same from a Talos recovery on Base Sepolia"); the story names the SDK call (`prepareDepositToWatch`); the SDK snippet starts `// from the repo until npm`; the FAQ says the web app doesn't show "not seen yet" yet | default | F-31. The old "Prepare a fix: top up" link to `#board` went in the A5 rewrite; the story card is plain text |

## 2026-12-04 (audit fixes)

From the frontend audit (`.tools/audit/frontend.md`, findings F-01 to F-35). The agent made these calls while fixing it;
they are `default` until the user says otherwise.

| # | Decision | Status | Notes |
|---|---|---|---|
| A1 | "One dark card per view" means **at most one dark card per section** (a `.box`, the hero frame, the pinned story). The hero scene, the story stage, code blocks and the nav are imagery or chrome, not cards. The hero row's tiles and the evidence carousel's critical slides became light to comply | default | F-28. The tiles were the only directed-by-nobody dark surfaces; the scene card stays dark as imagery |
| A2 | Pip's rule is "never next to an action": freeze confirmations, hold-to-confirm, irreversible actions, wallet prompts, errors about the user's own transaction. On board cards Pip shows the station's state, **asleep beside Critical included** | default | F-29. Chosen over hiding Pip on critical cards, because the approved Run E story, the "Drain" demo, deck slide 07 and the Run E post all show sleeping Pip as the silent failure. Pip there is decorative (`aria-hidden`) |
| A3 | The board's Overall is the worst station's status (ok < info < warning < unknown < critical, as in `monitorAll`). Freshness names the chain that failed. The hero's "Watchers healthy" and the panel follow the same rule | default | F-01. Was a green OK whenever any single call answered |
| A4 | Developer links point at the `devtools-webapp` branch until PR #2 merges, then move to `main` | default | F-02. On `main` the MCP server has 17 tools, the API 19 routes, and `deploy.sh` and `monitorAll` don't exist. A comment in `landing/index.html` marks the links |
| A5 | The Run E story says what EVIDENCE.md says: deployed with 0 REACT, one event lost, a 1 REACT top-up. The fuel tube starts empty | default | F-03. Was "its fuel runs out", "every later event was lost", "top up 0.5 REACT" |
| A6 | No colour literals outside `:root`. CSS derives tints with `color-mix()`; three alpha tokens added (`--shadow-box`, `--hover-on-dark`, `--ring-soft`). `check-tokens.mjs` enforces it; `v1/` is archived and exempt | default | F-27 |
| A7 | Hold to confirm is timed by its own 1.2 s timer, never by the animation, with a "Keep holding… 1.2 s" text cue | default | F-10. Under reduced motion a 300 ms tap used to trip the breaker |
| A8 | Destructive red buttons use `--red-ink` behind white text (5.5:1). Vivid `--red` stays for the bead, dots and glows | default | axe: white on `--red` is 3.4:1 |

## 2026-12-04

| # | Decision | Status | Notes |
|---|---|---|---|
| L1 | Build the landing sections: Problem, How it works, Why it's different, Build on Wrackline, FAQ | approved | User: "2, yes" |
| P3 | The docs get their own page or site, separate from the landing page | directed | "The docs should have it's own page" |
| P4 | Publish the SDK to npm only after an audit and a review for user and developer friendliness. Until then, link to GitHub and say "npm after audit" | directed | |
| N1 | Nav drops down like the user's reference clip: the bar grows into the panel, the page dims, items fade in late, switching closes then reopens | directed | "that's the way the nav bar should drop-down … watch each motion to grasp its fluidity". Measured frame by frame; see motion.md |
| N0 | Nav items: logo · How it works · Use cases ▾ · Developers ▾ · Evidence · GitHub · CTA | default | Proposed; the user's reply addressed the motion, not the items |
| P2 | The in-app read/write UI with wallet connect comes later, after the landing page and docs | directed | "an in app with read and write and wallet connect will be a task for later" |
| P1 | Build a docs site in the style of docs.base.org, docs.genlayer.com and docs.theinterfold.com | directed | "yes, docs page". The footer reference is still to come from the user |
| H3 | Replace the E / B / R letter discs with the real chain logos | directed | "replace the E, B, R with actual logos of base, ethereum and reactive network". Official marks, unmodified, on white discs. See `docs/moodboard/assets/logos/SOURCES.md` |
| H2 | Hero backdrop rebuilt as a live 3D night beach, after the user's architecture-site reference: framed full-bleed scene, floating white panel, pins on the image, bento row under it | directed | "the backdrop in the hero card lacks a lot. the design, the backdrop pure/animation itself." |
| H1 | Headline top-left over the sky, not bottom-left as in the reference | default | So the text doesn't cover the receipts along the beach |
| D1 | Colour reading: neutral greys, vivid colour only as pops (dots, pills, numbers, the bead) | approved | User: "yes, that." |
| V1 | Nav as a floating dark pill with a white logo circle and a white CTA pill | directed | From the user's reference 1 |
| V2 | Font, text and layout like the user's reference 2: one sans family, two-tone headlines, bento cards, big numbers with grey units, one dark card | directed | Fraunces serif dropped. "One dark card" is defined per section by A1 |
| V3 | Keep the animations, micro-interactions, mascot animations, state machines and transitions, restyled to fit | directed | "I do like the animations, micro interactions (will delve deeper into this), the mascot animations too and the state machines & transitions." |
| B1 | Keep the name Wrackline. Tagline: "When it happens there, it happens here." | default | |
| B2 | Logo: wave + bead + small moon. The favicon drops the moon | default | The four-element v1 mark was simplified |
| B3 | Mascot: Pip the sanderling, never next to danger, never speaks | default | "Danger" is made precise by A2 |
| D6 | Status as shaped dots in pills (they replace the v1 coastal flags) | default | |
| D10 | Hold to confirm (1.2 s) for tripping the breaker | default | A7: the hold is timed apart from the animation |
| D11 | No Rive. The barrier is SVG + GSAP | default | Rive files need the Rive editor |

## Open

- **Audit decisions A1–A18:** made by the agent on 2026-12-04; waiting for the user to approve or overrule them.
- **Left from the audit:** on SwiftShader the scene's first draw is still one long task of about 420 ms (budget 200 ms);
  real GPUs with parallel shader compile should be under it, but nobody has measured one. Android and other systems
  without Arial get no metric-matched fallback face. `style-src` still needs `'unsafe-inline'` until the `style=""`
  attributes move into classes.
- **Public API writes and MCP writes:** the user asked whether the API should be writable and what the concerns are for a writable MCP. Recommendation given; awaiting a decision.

- **D3:** Geist or Inter? Geist is shipped.
- **D4:** Keep a serif just for the wordmark? Currently no.
- **Micro-interactions:** the user wants to go deeper. Waiting for which ones first (nav, cards, buttons, Pip, pins,
  panel).
- **Hero scene:** waiting for feedback on mood, colour, camera angle and pin density.
- **App adoption:** when to restyle `apps/web` to this system.
