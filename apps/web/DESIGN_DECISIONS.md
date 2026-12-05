# Design decisions for the in-app view (`apps/web`)

Calls made while building the web app as the user-facing in-app view (2026-12-04). They follow the design system skill
(`.kiro/skills/wrackline-design-system`, v0.6, branch `design-moodboard`): tokens, Geist, status pills with shaped dots,
Pip's rules, plain copy. The skill itself was not edited: the integrator copies these into the skill's
`references/decisions.md`. IDs B1.. are this app's; the landing and docs use A1... Where an entry overlaps an A entry, it
says so.

Status: **directed** (the owner asked for it) or **default** (proposed here, not yet approved).

## Surface and colour

- **B1. The app is dark.** Page `--ink`, main panel `--dark`, cards translucent `--dark` (90%) with a 16 px backdrop
  blur, text `--on-dark`, secondary text `--on-dark2`. The landing and docs stay light. *Directed.* The owner's
  references A, B and C are all dark; pops keep their meaning, and vivid pops are used for numbers and dots on dark, as
  the skill allows.
- **B2. App roles over the tokens, all `color-mix()` of tokens:** `--glass`, `--glass-strong`, `--err` (red mixed toward
  `--on-dark` for small text on dark), `--chart-blue` (blue lightened for bars and dots: plain `--blue` is under 3:1 on
  `--dark`), `--proven` (between green and that blue). No new hex values; `tokens.css` is the skill's file, copied
  unchanged. *Default.*
- **B3. The one-dark-card rule (rule 7, A1) does not apply inside the app.** The whole surface is dark, so hierarchy
  comes from the glowing Get started card, the white primary pill and the big numbers. *Default.*
- **B7. Backdrop:** the night beach (sky with clouds, crescent moon, dark sea with the moon's glint, foam, sand, the
  wrack line with a few receipt beads in red, green and teal) as a 320×180 ordered-dither (Bayer 4×4) image over six
  greys between `--ink` and `--on-dark`, drawn once into a canvas from the tokens and scaled with crisp pixels. Static:
  no animation, no WebGL, no network image, so nothing to do for reduced motion. *Default.*
- **B19. Chain marks:** the footer's Built on column uses the official marks, vendored unmodified from the moodboard
  (`src/assets/logos/`, sources in the moodboard's `assets/logos/SOURCES.md`), on 28 px white discs. Elsewhere the app
  still prints the chain's name ("Base Sepolia"), the skill's fallback. *Default.* Was: no marks at all.

## Shell and navigation

- **B4. Shell:** a 280 px sidebar that collapses to a 76 px icon rail (remembered in `localStorage` under
  `wrackline.sidebar.collapsed`, with `try/catch`), next to a rounded main panel (26 px radius). Sections General
  (Overview), Uses (Release, Freeze, Net, each an expandable item whose children hang off a hairline), Other (Evidence);
  then Docs, What's new, the account card and the collapse toggle. The current item is a raised `--dark2` pill. Below
  860 px the sidebar is an off-canvas drawer behind a top bar (logo, search, menu). Collapsed items keep their names
  (`aria-label`, `title`). *Default.*
- **B5. Command palette** (`/`, Cmd+K, Ctrl+K): the docs' search pattern (A23), a modal dialog with an ARIA 1.2 combobox
  over a listbox; ArrowUp/ArrowDown/Home/End, Enter runs, Escape closes and returns focus. Navigation and account
  actions, plus "Open the docs" and "Open the landing page". "/" does nothing while typing in a field. *Default.*
- **B26. The shortcut badge follows the platform:** on Apple platforms the search field shows ⌘K, with the ⌘ drawn as an
  SVG; elsewhere it shows the text "Ctrl K". Detection: User-Agent Client Hints `platform`, else `navigator.platform`,
  else the user agent (iPadOS reports "MacIntel"). The button carries `aria-keyshortcuts="Control+K Meta+K /"`, the badge
  is `aria-hidden`. *Default.*
- **B27. The sidebar tagline is one line:** 11 px, `--on-dark2`, `nowrap` with an ellipsis if the column is narrower
  (the full line is in `title`); the rail shows only the mark. It no longer wraps under "Wrackline". *Default.*
- **B28. Links to the site are relative, GitHub is absolute.** The app is published at `docs/moodboard/app/`, next to
  `landing/` and `docs/`, so the docs are `../docs/...` and the landing is `../landing/index.html`. The bases live in
  `src/config.ts` (`SITE_BASE`, `LANDING_BASE`, `DOCS_BASE`). The footer's links open in the same tab, as on the site
  (A27); the sidebar's Docs item opens a new tab and says so, so a half-finished review is not lost. *Directed* (relative
  links), *default* (the new-tab exception).

## Board and data

- **B6. Get started card** with a glowing border: a conic gradient of the five pops as the border plus two soft glows.
  Steps tick from real state only: signed in (or a wallet connected), a Base Sepolia balance above zero, a commitment
  sponsored by the account on the gate. Step 1 is "Sign in with GitHub" in the Privy build and "Connect a browser wallet"
  in a build without a Privy app id. The one multi-pop gradient in the app. *Default.*
- **B8. Pip** appears only as decoration on the board's stations (`one` ok and info, `curious` warning, `fog` unknown,
  `sleep` critical) and in empty states without a button (`alone`). Never next to Sign in, Lock, Release, a wallet
  prompt, a review or an error (A2, rule 11). *Default.*
- **B9. Status pills on dark:** an 8% `--on-dark` tint; Unverified is a dashed `--on-dark2` outline with no fill and no
  glow; Critical gets a red tint and the blinking square; info and pending use the diamond in `--chart-blue`. A
  `pending` status (diamond, blue) marks "Waiting for the event". *Default.*
- **B10. Metric cards** (reference C): label, big number, one plain line under it, and a delta pill top right only
  against a real earlier read in this browser session (`sessionStorage`). "+3" green, a fall amber, "±0" neutral. A failed
  read shows "–" and Unverified, never a number. *Default.*
- **B29. One retry before Unverified.** The board's first read sends dozens of calls to three public RPCs at once, and a
  rate-limited burst (HTTP 429) used to mark a healthy component Unverified ("Epochs cleared" did, while the engine's
  `epochsCleared()` was 1). Now a component that fails is read once more after 2.5 s plus jitter; one that answers
  replaces the failed one, one that fails twice stays Unverified. The watch diagnosis gets the same single retry.
  *Default.*
- **B11. Over-time chart:** the live gate's Proven (blue) and Wracklined (green) events per hour since the gate's deploy
  block, from its logs (200-block windows, cached in `localStorage`, only new blocks re-read). **Columns, two per hour,**
  drawn 1:1 in CSS pixels; no line between hours, because a line suggests values that do not exist. Hours are the
  viewer's local time and the zone is named ("Hours in your time zone (UTC)", "Dec 4, 17:00 to 18:00 UTC"). Hover or the
  arrow keys select an hour: a soft band, a dashed guide, a tooltip that sits right of the guide in the left 55% of the
  plot and left of it beyond (it never leaves the card), and the hour in a white pill on the axis. A table of the same
  numbers sits under it. *Default.* Was: an area chart stretched with `preserveAspectRatio="none"`, which made one busy
  hour look like a spike falling to zero.
- **B30. Focus on the chart is an inset ring** on the plot's own box (`::after`, 2 px `--on-dark`, inside 8 px of
  padding), not an outline around the SVG. It never covers the axis labels, the big number or the subtitle. The skill's
  rule allows an inset ring where an outline would collide (components.md, "Focus ring"). *Default.*
- **B12. Commitment states:** underline tabs (All / Mine) over a segmented bar and four stat tiles: Funded (blue),
  Proven but not released (`--proven`), Released (green), Reclaimed (`--on-dark2`, neither good nor bad). From the
  gate's events, with the gate's own rules for "proven". *Default.*

## Release flow and transactions

- **B13. Release stepper:** Lock, Waiting for the event, Proven, Released (or Reclaimed, which replaces the last two).
  Pills joined by hairlines; the leg into "Waiting" is dashed (no delivery acknowledgement). A stage advances only on the
  gate's own reads, never a timer. *Default.*
- **B31. The review speaks plainly; the SDK's text is for developers.** Each step in a review is one or two plain
  sentences read from that step's own calldata, so the sentence matches what the wallet will sign: human amounts ("1.00
  test USDC", never base units), short addresses as links with a copy button ("0x1d77…1239"), "you" for the connected
  account, the label the user typed ("obligation 'audit-3'"), the origin chain by name, and times in local time with the
  zone ("after 18:40 UTC"). A short amber caution sits under a step only where it matters ("Lock it before the event
  happens"). A step that carries value always says how much it sends (W-07). The SDK's description (full addresses,
  ids, CAPITALISED warnings), the checks it lists, and the raw chain id, target, value and calldata are in the closed
  Developer details. Applies to every runner: lock (approve, commit), release, reclaim, claim, mint, watch and gate
  top-ups, the guarded vault, and the role-holder actions on Freeze. *Directed.*
- **B14. Developer details** are one closed `<details>` per review: for each step the SDK's description, its checks and
  the raw fields, then the action's ids and a "Copy & run" SDK snippet in a dark code card with line numbers and a copy
  button. Code is text, never HTML. *Default.*
- **B22. Copy:** "This would fail: X. Nothing was sent." for a simulated revert, "Couldn't read this. We won't call it
  healthy." for failed reads, "Get test ETH" with Base's faucet list when an account cannot pay for gas. *Default.*
- **B23. Field labels name only the field** (`<label for>`); hints and errors are `aria-describedby`. *Default.*
- **B24. "Get test ETH" is a note, not an error:** an amber-bordered box with the faucet list link and the user's
  address to copy. Before every write the runner compares the step's chain balance with the value plus the simulated gas
  at the current fee (with 30% headroom); if it is short, the wallet is never asked. Running out of test gas is
  expected for a new embedded wallet. *Default.*

## Account and sign-in

- **B15. Account card:** signed in with GitHub (Privy), the GitHub avatar (`avatars.githubusercontent.com/u/<id>`, from
  the GitHub account's numeric subject), `@handle`, the short address and network; with a browser wallet, a drawn round
  avatar (two pops chosen from the address) and "Browser wallet". The ⋮ menu: Copy address, View on explorer, Get test ETH
  (the Base Sepolia balance, then Base's faucet list), Sign out (or Disconnect), and "Use another wallet" when several
  browser wallets are installed. The avatar origin is in the Privy build's `img-src` only; the plain build loads no
  remote image. *Directed* (contents), *default* (the avatar source). Was: no GitHub avatar.
- **B16. Without a Privy app id** the account area says, in muted text, "GitHub sign-in is off in this build (no Privy
  app id)", and "Use a browser wallet" lists every EIP-6963 wallet by name. Not a warning pill: nothing is wrong.
  *Directed.*
- **B17. Privy's modal** is themed dark, `accentColor` read from `--blue` at runtime, the Wrackline mark as the logo,
  "Sign in to Wrackline" and one line ("GitHub gives you your own test wallet. Testnet only, no real funds."). Privy's own
  confirmation screen stays on and comes after the app's review and simulation. *Default.*

## Footer

- **B18. The app's footer is the site footer**, ported from `footer()` in `docs/moodboard/shared.js` and the `.ft` block
  of its `styles.css` with the same class names and values (components.md, "Footer"): a `--dark` panel with a 56 px top
  radius (36 px on phones) and seeded tide lines (the same seed, so the same lines), the mark in `--on-dark` with the
  red bead, "Wrackline" in two tones and the italic tagline, Project and Built on on the left, the two pills in the
  centre, Quick links in two columns on the right, then the base row with the chips "Testnet only", "Not independently
  audited" (links to the docs' Security page) and "© 2026 Wrackline". The app's differences: "Open the app" becomes
  **"Open the landing page"** (`../landing/index.html`); the base-row note says what the app keeps in the browser
  ("No cookies. Settings and a cache of the gate's events stay in this browser.", and in the Privy build that GitHub
  sign-in keeps a Privy session); the panel has a `--dark-line` hairline so it separates from the dark main panel; and
  sizes the site ties to the viewport (`vw`) are tied to the panel (`cqi`), with the site's 1100 and 640 px breakpoints
  as container widths, because the app's panel is narrower than the window. *Directed.*

## Type and glyphs

- **B32. No glyph outside the vendored Geist subsets.** Checked against the fonts' cmap tables: the latin subsets have
  · … “ ” © − ± – and lack → (U+2192), ↗ (U+2197), ⌘ (U+2318) and ✓ (U+2713), which rendered as empty boxes. Those four
  are always SVG: the external-link mark is the footer's 10×10 `.ft-ext` path, the pill arrow is the landing's `ARROW`,
  ⌘ is a drawn glyph, the check is the `check` icon. A unit test fails if a source file prints one of them. *Default.*

## Motion

- **B25. Reduced motion:** the palette's fade, the chevron turn, the sidebar width change, the ok dot's breath, the
  critical blink, the footer's tide drift and the pill arrows all stop under `prefers-reduced-motion`. There is no Calm
  water toggle in the app yet. *Default.*

## Uses

- **B20. Net is read-only and marked "Soon":** the ledger, the engine, an epoch's obligations and the netting
  scratchpad. No write forms until the write flow is designed. *Directed.*
- **B21. Freeze is a status page:** scope, who can act and the watch. Trip, unfreeze, handover, metric emit and re-arm
  appear only when the connected account holds the role on-chain; a visitor reads "you can watch the status here;
  nothing on this page asks you to sign". The guarded demo vault and the REACT top-up are in closed drawers. *Directed.*

## Open

- A Calm water toggle in the app (B25).
- Chain marks next to chain names outside the footer (B19).
- No GSAP, Motion or React Spring yet: counters and the board re-sort are not animated (`motion.md`).
- The no-Privy main chunk grew from 196.5 kB to about 260 kB gzip with wagmi and TanStack Query (the owner's choice
  for reads and writes). Splitting the pages into lazy chunks would bring the first load down; not done.
