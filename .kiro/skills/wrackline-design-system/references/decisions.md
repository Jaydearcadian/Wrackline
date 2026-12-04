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

- **Audit decisions A1–A8:** made by the agent on 2026-12-04; waiting for the user to approve or overrule them.
- **Left from the audit:** a size-adjusted Geist fallback face (CLS 0.066, budget 0.05), a lighter or deferred three.js
  load (F-17), vendoring the CDN scripts or pinning three.js with an import map (F-12; the four static CDN tags now
  carry SRI), a shared `docs/moodboard/shared.js` for the code `landing.js` and `main.js` duplicate (F-34), and running
  `check-tokens.mjs` in CI.
- **Public API writes and MCP writes:** the user asked whether the API should be writable and what the concerns are for a writable MCP. Recommendation given; awaiting a decision.

- **D3:** Geist or Inter? Geist is shipped.
- **D4:** Keep a serif just for the wordmark? Currently no.
- **Micro-interactions:** the user wants to go deeper. Waiting for which ones first (nav, cards, buttons, Pip, pins,
  panel).
- **Hero scene:** waiting for feedback on mood, colour, camera angle and pin density.
- **App adoption:** when to restyle `apps/web` to this system.
