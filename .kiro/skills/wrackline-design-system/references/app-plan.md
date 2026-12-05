# The app (`apps/web`): proposed behaviour

Status: **approved 2026-12-05 ("Yes to all") and built** (decisions P9 to P11, A43 to A45). The landing items at the end are still for later. The owner's brief (2026-12-05): the app "isn't
offering any real way for the average user to go about using it. feels super complex right now… there's no way to
understand what a payout does or how to even use it, the sagas, etc. same with commitments and finding a proof or the
freeze or the netting." The UI is frozen until this plan is approved (decision P8).

## What is wrong today

1. **It is organised by contract, not by task.** "Lock a payout", "My commitments" and "Find a proof" are three steps of
   one story split into three pages, named in the gate's vocabulary.
2. **The story has no middle.** Lock a payout keys it on an obligation or a saga, but nothing in the app makes that
   event happen. The visitor locks tUSD and then waits for something they can't trigger or see.
3. **Words before meaning.** Commitment, proof, origin, key, topic0, sponsor and callback appear before the visitor knows
   what a payout is for. Hashes and base units sit in the main text.
4. **No test funds path.** A new wallet has no tUSD. Mint is buried in Lock as a harness step, on one chain only.
5. **Freeze and Net are read-only dashboards.** A visitor can't trip the breaker (guardian only), and Net's write
   button is missing ("soon"). The scratchpad is offline and unexplained.
6. **"About this app"** on the overview repeats the safety notes in a wide card nobody needs on every visit.
7. Copy leftovers: `tUSDC` as the default symbol in the commitment card.

## Principles

- **One task per screen, named as the user would say it:** "Pay someone when a bill is settled", "Pay someone when a
  job ends", "Freeze a vault", "Net our debts".
- **Every screen answers three questions at the top:** what this is (one sentence), what you can do here, and what
  happens next.
- **Show the journey as a timeline.** One component everywhere: Locked → Event on the origin chain → Reactive picked it
  up → Proof on Base → Released (or Returned). Each step shows its time, a plain sentence, and an explorer link. The
  live state and the recorded runs use the same timeline.
- **No dead ends.** Every state has exactly one primary action (or says "nothing to do, here's why, and when").
- **Plain first, details folded.** Amounts in tUSD with two decimals. Hashes, ids, topics and calldata go in a
  "Details" disclosure. The glossary below is the only vocabulary in primary text.
- **The safety flow does not change:** simulate, review in plain words, sign in your own wallet, read the receipt back.

## Plain words (used in the UI and as "What's this?" tips)

| Term | In the UI |
|---|---|
| Commitment | **Payout**: tUSD you lock for someone, released only when something happens on another chain |
| Origin event | **The trigger**: a bill settled on Ethereum Sepolia, or a job ending on Base Sepolia |
| Obligation | **Bill**: a debt a named debtor settles through the SettlementDesk |
| Saga | **Job**: a task an agent runs with funds in escrow. It ends recovered, rolled back or completed |
| Proof | **Proof**: Reactive Network's note on Base that the trigger happened. It lets anyone release the payout |
| Release | **Release**: send the payout to the person you named. Anyone can press it once the proof is there |
| Reclaim | **Take it back**: after your deadline, if no trigger came |
| Scope / freeze | **Freeze**: a switch that stops guarded vaults on other chains within seconds |
| Epoch / netting | **Netting round**: debts registered together; only the difference moves |

## Navigation

Sidebar (collapse toggle at the top, as now): **Home**, **Payouts**, **Freeze**, **Net**, **Proofs** (the recorded
runs). Top bar: theme toggle, wallet widget. No footer.

## Flows

### First visit (Home)

- Three cards, one per use, each with a one-line explanation, its live status and a **Try it** button.
- A **Get set up** checklist that ticks itself from chain reads: wallet connected; test ETH on Sepolia and on Base
  Sepolia (faucet links when empty); **tUSD on both chains** (one button each: mint 100 tUSD with
  `prepareMintTestUsd`, the SDK faucet).
- The health board shrinks to one line ("All 4 watchers healthy") that opens the full board.
- **Remove "About this app".** Its points move to where they matter: the key notes into the connect step, "what this
  does not guarantee" into a Help page linked from the sidebar.

### Payouts

A three-step **Create a payout** wizard:

1. **When should it pay?** Two big choices: *When a bill is settled* (SettlementDesk) or *When a job ends* (SagaDesk:
   recovered, rolled back, or either). One example sentence under each.
2. **Who, how much, until when.** Recipient (default: you), amount in tUSD, and "take it back after" (default 1 hour,
   minimum 10 minutes). For a bill: the debtor (default: you, with the trust note from audit O-01) and a label the app
   suggests.
3. **Review and lock.** The plain sentence, then the usual simulate and sign.

Then a **Make it happen** panel on the same screen, because on testnet the visitor can play the other side:

- Bill: "Settle it now" (approve and settle from the debtor's wallet, on Sepolia). The app switches chain for them.
- Job: "Open the job" (before the payout, if not open), then "End it: recovered / rolled back / completed", each with
  its effect on the payout shown before signing ("completed releases nothing").

The **timeline** follows live: event seen on Sepolia → proof on Base (usually 1 to 2 seconds after the event's block) →
**Release** button lights up → Paid, with the receipt.

**My payouts** replaces "My commitments" and "Find a proof": cards grouped by state, each with one action.

| State | Card says | Action |
|---|---|---|
| Waiting for the trigger | "Waiting for bill 'rent-12' to be settled. You can take it back after 14:05." | Make it happen / Take it back (when allowed) |
| Proof is in | "Bill settled at 13:52. Ready to release." | Release |
| Paid | "Paid 1.00 tUSD to 0x1d77…1239 at 13:53." | View receipt |
| Taken back | "Returned to you at 14:06. No trigger came." | none |
| Blocked | "A proof exists, so it can't be taken back. Release it instead." | Release |

The proof search runs inside each card automatically. Lookup by id moves to a search box at the top of the list.

### Freeze

- **See it:** each guarded vault as a card (Open / Frozen since 13:40, by a decision or by the detector), the
  unfreeze countdown, and the trip history with timings.
- **Try it:** deposit to the demo vault and withdraw. While it is frozen the withdraw is simulated and refused with
  "Frozen: the breaker stopped this vault", and the wallet is never asked.
- **Trip it:** guardian controls appear only to the guardian's address. For visitors, two options to decide:
  (a) a link to deploy their own breaker (works today, needs a terminal), or (b) a public **playground breaker** on its
  own scope where anyone may trip and, after the timelock, unfreeze. Option (b) is new contract work (an open
  `GuardianController` variant) and about 0.5 REACT; it makes freeze tryable in the browser.

### Net

- **This round:** the open epoch's debts as a ring diagram with gross owed and the net that would move.
- **Add a debt you owe:** creditor and amount; the plan from `clearing.prepareRegister` shows "deposit 10 tUSD, then
  register" before signing. The collateral is locked at registration.
- **Close the round:** shown to the clearer, and to everyone once the round has been open an hour. After it clears:
  "70 owed, 30 moved", each payment, and the free balances.
- The offline scratchpad becomes **What if**: the same diagram for debts you type, clearly labelled as not on-chain.

### Proofs (recorded runs)

The recorded runs, filterable by use, each opening the same timeline as a live payout, plus the attacks that reverted
("Tried to release twice: refused with NotFunded").

## Wallets

Today: **Coinbase Smart Wallet** (passkey, no extension) and every **browser extension** that announces itself
(MetaMask, Rabby, Brave, Coinbase Wallet, and others through EIP-6963). Missing: phone wallets and QR codes, which need a
WalletConnect (Reown) project id. With an id, the build adds WalletConnect, MetaMask mobile and Rainbow. Email or
social login needs a provider account (Privy, Dynamic, Web3Auth) and its app id. Lasna steps (REACT top-ups) need a
browser wallet; the smart wallet does not support Lasna.

## Backend for this plan

| Need | State |
|---|---|
| tUSD faucet on both chains (SDK, relay, MCP, API) | done: `prepareMintTestUsd`, `testusd_prepare_mint` |
| Settle and saga writes for "Make it happen" | done in the SDK; MCP and API: `settlement_prepare_settle`, `saga_prepare_open`, `saga_prepare_end` |
| Saga `complete` | done: `saga.prepareCompleteSaga` |
| Proof search, receipts, commitment state | exists: `findProof`, `findWracklined`, `getCommitment` |
| O-01 (settlement id binds creditor and token) | done: release stack v2 |
| Playground breaker (Freeze option b) | done: `DEPLOYMENTS.playground`, `breaker.preparePlaygroundTrip` / `preparePlaygroundUnfreeze` |

## Landing page, later (directed, not now)

- Remove every "not independently audited" mention and every "moodboard" reference from the official site UI (L3).
- "Why it's different": the card "No keys, anywhere" is wrong; users, the guardian, the clearer and the contract
  owners hold keys. What is true: **no key on any server** (the SDK, MCP server and API build unsigned transactions; the
  API only broadcasts what a user already signed). The comparison row "Keys: None held" becomes "No server key. Users
  sign in their own wallets". The board's heading says "Five watchers" and there are four (L4).
- The Run E story ("A watcher on the coast"): the copy column uses too little of its card (L5).
