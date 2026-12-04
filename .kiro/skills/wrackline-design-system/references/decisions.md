# Decision log

The user's decisions override every other file in this skill. Add new entries at the top, with the date and the user's
own words where possible.

Status values:
- **approved:** the user said yes.
- **directed:** the user asked for it.
- **default:** proposed and not objected to.
- **open:** waiting for an answer.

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
| V2 | Nav as a floating dark pill with a white logo circle and a white CTA pill | directed | From the user's reference 1 |
| V2 | Font, text and layout like the user's reference 2: one sans family, two-tone headlines, bento cards, big numbers with grey units, one dark card | directed | Fraunces serif dropped |
| V2 | Keep the animations, micro-interactions, mascot animations, state machines and transitions, restyled to fit | directed | "I do like the animations, micro interactions (will delve deeper into this), the mascot animations too and the state machines & transitions." |
| B1 | Keep the name Wrackline. Tagline: "When it happens there, it happens here." | default | |
| B2 | Logo: wave + bead + small moon. The favicon drops the moon | default | The four-element v1 mark was simplified |
| B3 | Mascot: Pip the sanderling, never next to danger, never speaks | default | |
| D6 | Status as shaped dots in pills (they replace the v1 coastal flags) | default | |
| D10 | Hold to confirm (1.2 s) for tripping the breaker | default | |
| D11 | No Rive. The barrier is SVG + GSAP | default | Rive files need the Rive editor |

## Open

- **Public API writes and MCP writes:** the user asked whether the API should be writable and what the concerns are for a writable MCP. Recommendation given; awaiting a decision.

- **D3:** Geist or Inter? Geist is shipped.
- **D4:** Keep a serif just for the wordmark? Currently no.
- **Micro-interactions:** the user wants to go deeper. Waiting for which ones first (nav, cards, buttons, Pip, pins,
  panel).
- **Hero scene:** waiting for feedback on mood, colour, camera angle and pin density.
- **App adoption:** when to restyle `apps/web` to this system.
