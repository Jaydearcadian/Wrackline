---
title: Use the app, end to end
kicker: Get started
description: Every use of Wrackline from the browser, step by step, with what you will see at each step. The same tracks as the app's own Guide page.
sources: apps/web/src/pages/Guide.tsx, apps/web/src/pages/payouts/NewPayout.tsx, apps/web/src/pages/Playground.tsx
---

The app runs everything on testnets with free test money. Open it from the landing page's **Open the app** button, or
at [`app/index.html`](../../app/index.html#/guide). Its **Guide** page has the same tracks as this page, and the steps
the chains can confirm tick themselves.

## 0. Get set up {#setup}

About 2 minutes.

:::steps
1. **Connect a wallet.** Top right. Without a wallet, create one with a passkey (Coinbase Smart Wallet). MetaMask, Rabby, Brave and other browser wallets appear under "Installed".
2. **Get a little test ETH** on Base Sepolia and on Ethereum Sepolia: a few thousandths of an ETH each. Home links to the faucets.
3. **Get tUSD on both chains.** One click each on Home mints 100 tUSD, a test dollar with no value. Any later step that needs more mints what you're short first.
:::

## 1. A payout that waits for a payment {#bill}

About 5 minutes. You lock tUSD on Base Sepolia. It is released to the recipient once a payment is made on Ethereum
Sepolia. In real use two different people do those two things. Here your one wallet plays both, so you sign for both.
Only the third step, the proof, is automatic: Reactive Network records it and nobody signs.

:::steps
1. **Create the payout.** Payouts, then Create a payout. Choose **When a payment is made**, leave the payer empty (that is you), keep the demo payee, check **Who is who**, and sign: allow the gate to take the tUSD, then lock it.
2. **Make the payment, as the payer.** The page now shows the payout's timeline, with a badge on each step saying who acts, and a **Make it happen** panel. Make the payment there: your wallet switches to Ethereum Sepolia and signs approve, then pay.
3. **Watch the proof land.** The timeline's third step turns green, usually seconds after the payment's block. Reactive Network carried the event; nobody ran a bot and you sign nothing.
4. **Check the money arrived.** The timeline's last step turns green on its own, and My payouts shows **Paid automatically**. The same callback that recorded the proof paid the recipient, so you sign nothing. Only if more than four payouts waited on the same event is a release click needed.
:::

If the payment is never made, you can take the payout back after the time you chose, from My payouts.

## 2. A payout that waits for a job to end {#job}

About 5 minutes. The same, with a job instead of a payment. A job is a task an agent starts with money in escrow, and it ends one of three ways: completed, recovered (it failed and was cleaned up) or rolled back (it was cancelled).

:::steps
1. **Create the payout.** Choose **When a job ends a certain way** and **is recovered**. Review and lock.
2. **Start the job.** In Make it happen, start it: 1 tUSD goes into escrow on Base Sepolia for up to an hour.
3. **End it as recovered.** Before you sign, the page says whether the ending releases the payout. "Completed" never does.
4. **Check the money arrived**, as for a payment: it is paid in the same step as the proof.
:::

## 3. Freeze a vault on another chain {#freeze}

About 12 minutes, 10 of them waiting. The playground breaker is public.

:::steps
1. **Put 1 tUSD in the playground vault.** Freeze, then **Feel the freeze**: deposit, and withdraw once to see it works.
2. **Trip the breaker** with a reason, on Ethereum Sepolia. One trip every 5 minutes, for everyone. The vault on Base Sepolia freezes within seconds.
3. **Try to withdraw.** The app simulates it and shows "Frozen"; your wallet is never asked to sign a failing step.
4. **Unfreeze it.** Start the 10-minute timer, wait, then lift the freeze. Anyone may do both.
:::

## 4. Net debts {#net}

:::steps
1. **Add a debt you owe** on the Net page: a creditor (a second wallet of yours works) and an amount. The app deposits your collateral first if needed, then registers the debt.
2. **Close the round.** The clearer closes rounds, and anyone may once a round has been open an hour. Reactive Network then nets it.
3. **See what moved** in the Epoch card: the debts, the netting and each payment.
:::

## 5. Check it yourself {#check}

Every result is an on-chain event. **Proofs** lists the recorded runs with every leg's explorer link, and **Help** lists
what Wrackline does not guarantee. The same flows from code: [Try the live stack](page:get-started/try-it).
