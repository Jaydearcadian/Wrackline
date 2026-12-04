# Brand

## Concept

A **wrack line** is the line of seaweed and debris a high tide leaves on a beach: proof the water got there, even after
it has gone. Wrackline does that across chains. An event happens on one chain, Reactive Network carries its effect to
another, and a receipt is left on the record.

- **Tagline:** "When it happens there, it happens here."
- **Support line:** "Release, freeze or net across chains. No bot to run, and a receipt you can check."
- **Define the word early:** "A wrack line is the line a tide leaves on the beach: proof the water got there." Put this
  near the first headline, because most people don't know the word.
- **Positioning:** an event on one chain releases a payout, freezes a contract or nets debts on another. No bot to
  run, a receipt you can check, and a board that tells you when it has gone silent.
- **Emotional hook:** the silent failure (`docs/EVIDENCE.md` Run E). A watch with no REACT took one event, owed 0.0188
  REACT, then heard nothing. There was no error anywhere.
- **Personality:** a calm harbourmaster. Precise, unhurried, and honest about what it can't see. Loud only when
  something is wrong.

## Five metaphors, no more

| Metaphor | Means |
|---|---|
| Tide | an event happening |
| Wrack line + bead | the receipt |
| Barrier | freeze |
| Slack water | net (currents cancel) |
| Fog | unknown, never healthy |

Cut in v1, so don't bring them back: lighthouse light codes per chain, "Notice to Mariners", depth-sounding jargon. The
visuals can be poetic; the words stay plain.

## Voice and microcopy

Say **what happened, what it means, and what to do**, in that order. Use plain words and no nautical puns. Never claim
more than was observed.

| Moment | Copy |
|---|---|
| Simulated revert | This would fail: InsufficientBalance. Nothing was sent. |
| Cross-chain, pending | Mined on Sepolia. Watching Base for the freeze… |
| Not seen after 2 min | Not seen on Base yet. Reactive Network doesn't confirm delivery, so we keep checking. |
| Watch in debt | This watch owes 0.0188 REACT. It has stopped hearing events, and nothing else will tell you. Top it up |
| Unknown | Couldn't read this. We won't call it healthy. |
| Freeze landed | Frozen on Base. Withdrawals are blocked until a guardian unfreezes it here. |
| Release success | Released. Receipt on Base |
| No findings | Nothing to report. Calm water. |
| Empty epoch | Nothing owed this epoch. Calm water. |
| Panel freshness | Read 10:58:18 from Lasna and Base Sepolia. Again in 30 s. |

Amounts are human units with the token ("0.0188 REACT"), never raw wei. Hashes are shown short (`0x31649a43…80f9`)
with an explorer link.

The limits must appear on every surface (`packages/sdk/src/limits.ts`). Keep their meaning when shortening them:
- Routed is not settled.
- It can't see what never happens.
- There is no delivery confirmation.
- Debt is silent.
- Testnet, unaudited.
- One operator controls every contract.

## Logo

- **Mark:** a wave (the tide) with a red bead on it (the receipt) and a small crescent moon (Reactive Network). The
  source is `mark()` in `docs/moodboard/art.js`.
- **In the UI:** the mark sits in a **white circle**, the nav's logo button. `badge()` in `art.js` draws it.
- **Favicon:** drop the moon; keep the wave and bead in a circle (`favicon()`).
- **Wordmark:** lowercase `wrackline`, Geist 600, tracking −5.5%.
- **The bead** is the one colour that never changes, in any mode.
- **Motion:** on load the wave draws in, the moon fades in, and the bead drops with a bounce, once per session. The
  bead drops again whenever a transaction confirms or the page's first live read lands.
- **Don't:** gradients, recolouring the bead, making the moon the hero.

## Pip, the sanderling (mascot)

Sanderlings run along the exact edge of the waves, picking up what the tide brings. That is what a reactive watch does.

- **Shape:** teardrop body, round head, needle beak, hairline legs, dot eye. It uses the same 2.2 px line as the icons,
  with a white fill. The one accent is a red leg band. `pip(pose, { dark })` in `art.js` draws it, and it inverts on
  dark backgrounds.
- **Poses, each mapped to a state:**

| Pose | State |
|---|---|
| `one` (watching, on one leg) | ok |
| `run` | pending, crossing chains |
| `bead` (holding the bead) | receipt landed |
| `curious` (head cocked) | warning |
| `sleep` | in debt: silent |
| `fog` | unknown |
| `alone` | empty state |

- **Yes:** board cards, empty states, onboarding, 404, the hero (running to the newest receipt), social posts, three
  deck slides.
- **Never:** next to freeze confirmations, irreversible actions or critical errors. Pip never speaks; there are no speech
  bubbles.

## Chain marks

Use the official logos, unmodified, each on a white disc. The files are in `docs/moodboard/assets/logos/`, with sources
and usage rules in `SOURCES.md`.

| Key | Chain | File | Optical scale on the disc |
|---|---|---|---|
| `sepolia` | Ethereum Sepolia | `ethereum.svg`, the purple diamond from ethereum.org | 0.64 |
| `base` | Base Sepolia | `base.svg`, "The Square" from base/brand-kit | 0.44 |
| `lasna` | Reactive Lasna | `reactive.svg`, the press-kit symbol for light backgrounds | 0.70 |

- Use `chainLogo(key, size)`, or `data-art="chain:<key>:<size>"` in HTML.
- Chain marks are exempt from the pops rule. Never recolour, rotate, stretch or add effects. The Reactive press kit
  says this explicitly.
- Where a mark can't render, fall back to a dot and the chain's name. The dot colours are `--eth`, `--blue`, and
  `--dark` for Lasna.
