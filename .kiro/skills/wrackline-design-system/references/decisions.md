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

## 2026-12-05, evening (the landing fixed; the site wired together; the build skill)

| # | Decision | Status | Notes |
|---|---|---|---|
| L6 | Every "Open the board" call to action becomes "Open the app", into `app/index.html#/home` (landing nav, live panel, close; docs nav). The board stays reachable from the menus and the footer. | directed | "replace open the board with open the app to lead into the app" |
| L3 | Done: no visible "moodboard" or "not independently audited" on the landing, footer (chip now "Security review"), docs chrome or app. The SDK's testnet limit reads "Testnet only, with test tokens. Reviewed internally. Not for real funds." The docs' Security page still says what the review was. | directed | "remove any reference of not independently audited + moodboard references" |
| L4 | Done: "No key on any server" (feature card, builders head), comparison row "No server key", "Four watchers", current tool and route counts, the FAQ's out-of-date app answer. | directed | |
| L5 | Done: the Run E story uses its card: bigger captions and stage, captions stacked in one grid cell, a five-step rail that follows the scrub. | directed | "using too little space in that section/card" |
| P12 | The app links back to the landing page: **Website** at the bottom of the sidebar (and "Open the landing page" in the palette). | directed | "add a way to go to the landing page from the in-app" |
| P13 | An end-to-end **Guide** in the app (`#/guide`) and in the docs ("Use the app, end to end"): six tracks, steps that tick from chain reads where possible. | directed | "there still need to be a guide on how to go e2e in the app" |
| P14 | A companion skill, `wrackline-web-build`, documents how each surface is built, published and wired together. With this skill it forms one skill for building Wrackline's web apps and UIs: this one says what things look like and how they move; that one says how they are built and connected. | directed | "write off another connect skill to how you built each pages and how they are connected" |

## 2026-12-05, afternoon (the app plan approved and built; O-01; the playground)

| # | Decision | Status | Notes |
|---|---|---|---|
| P9 | The app plan (`app-plan.md`) is approved and built: Home (setup checklist, three uses, live network), Payouts (Create a payout in three steps, then the live timeline and Make it happen; My payouts), Freeze (playground first), Net (add a debt, close the round), Proofs, Help. P8's UI freeze is lifted for the app. | approved | "Yes to all 1-3" |
| P10 | Fix audit O-01 before the UI work: the settlement id binds the creditor and token; release stack v2 redeployed. The bill form asks for a creditor (default: a demo account) and a bill amount, which becomes the payout's `minOriginAmount`. | approved | Same reply |
| P11 | A public playground breaker, its own stack: anyone trips one scope (300 s cooldown) and anyone unfreezes it after the 600 s timelock. The Freeze page opens with it. | approved | Same reply |
| A43 | One timeline component for every story (payouts, the playground): done, current (pulsing ring, still under reduced motion), to come, skipped. The waiting leg is dashed. | default | Reused from the Stepper's idea, with words under each step |
| A44 | Writes that need tUSD mint the shortfall as their first step (TestUSD's open mint, to the connected account only, at most 10,000), so a new visitor never hits a dead end. | default | The review says so in plain words |
| A45 | Plain words in primary text: payout, trigger, bill, job, proof, release, take it back. Ids, topics and calldata only inside "Details". | default | The Help page holds the glossary |

## 2026-12-05 (themes, the app shell, wallets, native origins, and the UI freeze)

| # | Decision | Status | Notes |
|---|---|---|---|
| P8 | The UI is frozen until the owner approves the app plan (`app-plan.md`). Backend, contract and docs work continue. | directed (lifted by P9) | "finish every backend or contract level work, don't touch the UI and only propose a plan for what the UI should behave" |
| L3 (superseded) | Later: remove every "not independently audited" mention and every "moodboard" reference from the official site UI. | directed (deferred) | "remove any reference of not independently audited + moodboard references from the official website UI. not now though" |
| L4 (superseded) | Later: fix "Why it's different". "No keys, anywhere" is false (users, guardian, clearer and owners hold keys); say "no key on any server". The board heading's "Five watchers" should be four. | directed (deferred) | The owner flagged the section as erroneous and asked "api, SDK, etc can't sign?" They can't, by design: they build unsigned transactions. |
| L5 (superseded) | Later: the Run E story's copy column ("A watcher on the coast") should use more of its card. | directed (deferred) | "using too little space in that section/card" |
| L2 | The origins are named SettlementDesk, SagaDesk and TestUSD (tUSD). The earlier, vendored origins are never named; history says "the first settlement origin" and "the first saga origin". | directed | "don't mention cleara … clear any references … ensure everything is natively on reactive and wrackline" |
| V4 | One theme system on every page: `<html data-theme>` ("dark" or "light"), dark by default, stored as `wl-theme`, applied before first paint (`boot.js` on the site, `theme-init.js` in the app). Three token blocks in `tokens.css`; `check-tokens.mjs` keeps dark and light in step. | directed | "unifying the darkness or brightness across all pages too" |
| P5 | Wallets: RainbowKit 2 and wagmi 2. Privy was dropped because its docs require an app id and the owner has none. | directed | "if it still isn't possible … we can use rainbowkit/wagmi instead" |
| P6 | Wallet list: "Create a wallet" is Coinbase Smart Wallet (passkey, `smartWalletOnly`); "Installed" lists every EIP-6963 extension and `window.ethereum`; WalletConnect, MetaMask mobile and Rainbow appear only when the build has a Reown project id. | default | Phone wallets and QR codes wait for that id. |
| P7 | App shell: no footer; wallet widget top right; sidebar collapse toggle at the top of the sidebar; theme toggle in the top bar. | directed | "why is there a footer in app? why is there no connect wallet widget on the top right? why has the collapse sidebar gone down?" |
| A41 | RainbowKit under the app's CSP: `theme={null}` with its variables set through the CSSOM, `react-style-singleton` aliased to a shim, the modal's scroll lock in CSS, decorative images `aria-hidden`, and the neutral accent (`--on-dark` / `--ink`) for contrast. | default | No `'unsafe-inline'` in the app's `style-src`. |
| A42 | `check-tokens.mjs` skips `docs/moodboard/app/`, the published build of `apps/web` (minified third-party bundles with their own colours). The app's styles are checked in `apps/web`. | default | Same reason `vendor/` is skipped. |

## 2026-12-04 (the footer, from the owner's footer reference)

The owner sent a footer reference (a golf club site) and a brief for adapting it. The brief's own asks are `directed`
in substance; these rows record the calls the agent made in building it. They are `default` until the user says
otherwise. The component is in `components.md`, "Footer".

| # | Decision | Status | Notes |
|---|---|---|---|
| A32 | One footer markup, `footer({ base, landing, note })` in `shared.js`, returning a string. The docs build imports `shared.js` in Node and writes it into every page; the landing page and the moodboard insert it with `mountFooter()` in place of `<div id="site-foot">`. To make the import work, `shared.js` reads browser globals through `W` (null in Node) at its top level | default | Brief: "Put the footer markup in ONE place". The docs keep a footer without JavaScript; on the landing and moodboard it needs the page's module, as the board and the receipts already do. Replaces the A31 placeholder |
| A33 | The footer is chrome, like the nav: a `--dark` panel with a 56 px top radius rising out of the light page. It is not a dark card, so it doesn't count against "at most one dark card per section" (A1), and it holds none | default | |
| A34 | The background is about 29 seeded tide lines (`tideLines()`), `--on-dark` at 7–13%, cropped from the top so phones aren't distorted. The drift moves the whole layer (a composited transform, 28 s, `--slack`), is off under Calm water and reduced motion, and pauses off screen | default | Brief: "draw them as tide lines … optionally a very slow drift". Seeded so the docs build stays idempotent |
| A35 | The mark is drawn large without the white logo disc: wave and moon in `--on-dark`, the red bead as the only pop. The name is "Wrackline" on one line, "Wrack" in `--on-dark2` and "line" in `--on-dark` | default | The reference set the name on two lines; one line keeps the word whole at every width. The grey/ink split follows rule 6 on dark |
| A36 | "Open the app" is a white pill (the nav CTA's style), not a green one; "Read the docs" is `--dark2`. Both carry the round arrow disc | default | Green means release / ok (rule 2); white is the existing primary on dark (V1). The link is `app/index.html`, which 404s until the app is published there |
| A37 | No "partners" strip above the footer. The landing already has the hero's **Runs on** strip (the chain marks) and the eight-run evidence carousel, and the footer's **Built on** column carries the three marks on every page | default | Brief: optional, "only if it fits the skill" and "adapt it rather than duplicating". A marquee would be motion with no new information |
| A38 | Footer links open in the same tab, on the landing page too, and external ones carry a ↗. "Audit" goes to `docs/AUDIT.md` on `devtools-webapp` (A4); "Not independently audited" goes to the docs' Security page | default | A27. One markup can't differ per page; the landing's other links still use new tabs |
| A39 | The base row's line is "No cookies. Calm water is remembered in this browser." followed by the page's own facts: the landing's "reads the public RPCs directly" line, the docs' source commit and `llms.txt`, the moodboard's link to draft v1 | default | Brief. Keeps what the old footers said |
| A40 | The moodboard gets the real footer at its foot rather than a separate "Footer" specimen section | default | One copy to keep current; the moodboard shows the live component, as it does for the nav |

## 2026-12-04 (docs site, `docs/moodboard/docs/`)

The agent made these calls while building the docs site the user asked for (P1, P3). They are `default` until the user
says otherwise.

| # | Decision | Status | Notes |
|---|---|---|---|
| A19 | The docs are static pages generated by `docs/moodboard/docs/build.mjs` from Markdown in `content/`, with the output committed. Reference pages (deployments, SDK API, MCP tools, API routes, errors, contract ABIs, evidence outputs, changelog) are generated from the `devtools-webapp` branch at a pinned commit, read with `git show`, and say so on the page | default | githack serves files as-is. Pinning the commit makes the build deterministic: a second run writes the same bytes. Links to source use one constant, `SOURCE_BASE` (decision A4) |
| A20 | Information architecture: Get started, Learn, Build, Reference, Evidence, plus a changelog and a glossary; left sidebar, content column, right "On this page", prev/next, "Edit this page on GitHub" and "View as Markdown" on every page | default | After docs.base.org, docs.genlayer.com and docs.theinterfold.com (structure only). Every page has a Markdown twin; `llms.txt` and `llms-full.txt` sit at the docs root |
| A21 | The docs reuse the landing's nav: the drop-down moved from `landing.js` into `dropNav()` in `shared.js`, and its CSS (and the tabs') from `landing.css` into `styles.css`. The docs row is logo · Get started · Learn ▾ · Build ▾ · Reference ▾ · Evidence · search · GitHub · "Open the board" | default | The timings are unchanged (motion.md). Below 960 px the docs' search pill becomes an icon so the row fits at 861 px |
| A22 | The docs' CSP drops `'unsafe-inline'` from `style-src`: no `style=""` anywhere. Chain marks are drawn at build time with size classes (`.cmark.s18`), not `chainLogo()` | default | Stricter than the landing (A10, F-13). `connect-src 'self'` is for `search-index.json`; the docs read no chain |
| A23 | Search is client-side over a generated JSON index: a modal `<dialog>` holding an ARIA 1.2 combobox (`aria-activedescendant` over a `listbox`), opened by `/`, Cmd+K or Ctrl+K, closed by Escape with focus returned | default | No third-party service. Results are built with `h()`, never `innerHTML` |
| A24 | Docs pages use native scrolling: no Lenis | default | Anchors, the "On this page" highlight, find-in-page and sticky sidebars behave as readers expect. Motion on the docs is the nav, the tabs' pill and the search dialog's fade, all off under Calm water |
| A25 | Code blocks are dark chrome (`--dark`, the landing's `.c .k .s` colours) with a copy button; they are not cards, so a section may hold several (A1). Callouts are light cards with a status pill (Note = info, Warning = warning, Critical = critical). Each page has at most one dark card; only the home page uses one (the limits summary) | default | Status is a shaped dot plus a word (rule 3) |
| A26 | Headlines are two-tone: the grey line is the section ("Learn") or a kicker, the ink line the page title. The home page uses the tagline | default | `--ink3` only on that large grey line (rule 6) |
| A27 | External links open in the same tab | default | Fewer surprises for keyboard and screen-reader users; the landing still uses new tabs |
| A28 | Pip appears once in the docs: `pip("alone")`, decorative, in the search dialog's empty state | default | An empty state, never next to an action (A2) |
| A29 | The landing nav gains a "Docs" item (`../docs/index.html`) after Evidence, and its Developers menu's "Docs" item and the phone menu point there too (the menu item used to open `DEVELOPERS.md` on GitHub) | default | Two "Docs" entries going to different places would mislead |
| A30 | The limits list has nine entries, as `LIMITS` in `limits.ts` on `devtools-webapp` does (`release-race` was added by audit R-01). `brand.md` now lists all nine | default | The landing page already said nine; the skill still said eight |
| A31 | The docs footer is a minimal placeholder, marked in every page with a `FOOTER PLACEHOLDER` comment, until the user's footer reference arrives | default | P1: "The footer reference is still to come from the user". Superseded by A32: the reference came and the placeholder is gone |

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
| A18 | Copy: the release diagram's line says what is drawn ("Drawn from Run 1 (a settlement on Sepolia). Run 2 did the same from a saga recovery on Base Sepolia"); the story names the SDK call (`prepareDepositToWatch`); the SDK snippet starts `// from the repo until npm`; the FAQ says the web app doesn't show "not seen yet" yet | default | F-31. The old "Prepare a fix: top up" link to `#board` went in the A5 rewrite; the story card is plain text |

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

- **Audit decisions A1–A18, docs decisions A19–A31 and footer decisions A32–A40:** made by the agent on 2026-12-04; waiting for the user to approve or overrule them.
- **Footer:** "Open the app" links to `docs/moodboard/app/index.html`, which 404s until the app is published there.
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
- **About this app:** proposed for removal (its notes move to the connect step and a Help page).
- **WalletConnect:** needs the owner's Reown project id.
