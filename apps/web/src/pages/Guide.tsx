import { useState, type ReactNode } from "react";
import type { Address } from "viem";
import { breaker, getCommitmentById, getReleasingProof, saga, settlement, type Clients } from "@wrackline/sdk";
import { Icon } from "../components/art";
import { useApp } from "../lib/context";
import { ENOUGH_TUSD, useSetupState } from "../lib/setup";
import { useAsync } from "../lib/useAsync";
import { href, type RoutePath } from "../routes";
import { PageHead } from "./common";
import { D, GATE, payoutRecords, type PayoutRecord, type Trigger } from "./payouts/model";

interface Step { id: string; title: string; text: ReactNode; to?: RoutePath; go?: string; auto?: boolean }
interface Track { id: string; title: string; time: string; why: string; steps: Step[] }

const KEY = "wrackline.guide.v1";
const readTicks = (): Record<string, boolean> => { try { return JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as Record<string, boolean>; } catch { return {}; } };

/** How far the latest payout of a kind got, read from the chains: locked, triggered, proven, paid. */
async function progressOf(clients: Clients, rec: PayoutRecord | undefined) {
  if (!rec) return undefined;
  const c = await getCommitmentById(clients, GATE, rec.id).catch(() => undefined);
  const locked = !!c?.exists;
  const paid = c?.status === "Released";
  const proven = paid || (c?.status === "Funded" && !!(await getReleasingProof(clients, GATE, rec.id).catch(() => null)));
  let triggered = paid || proven;
  if (!triggered) {
    if (rec.trigger === "bill") triggered = !!(await settlement.getObligation(clients, D.sepolia.settlementDesk, rec.key).catch(() => undefined))?.settled;
    else { const j = await saga.getSaga(clients, D.baseSepolia.sagaDesk, rec.key).catch(() => undefined); triggered = !!j && (j.status === "RECOVERED" || j.status === "ROLLED_BACK"); }
  }
  const started = rec.trigger === "job" ? (await saga.getSaga(clients, D.baseSepolia.sagaDesk, rec.key).catch(() => undefined))?.status !== "NONE" : undefined;
  return { locked, triggered, proven, paid, started };
}

const latest = (account: Address | undefined, t: Trigger) => payoutRecords(account).find((r) => r.trigger === t);

/**
 * The end-to-end guide: four short tracks, each a numbered list of what to do, where, and what you will see. Steps the
 * app can check on the chains tick themselves; the others take a tick from you, remembered in this browser.
 */
export function GuidePage() {
  const { clients, account } = useApp();
  const setup = useSetupState().data;
  const bill = useAsync(() => progressOf(clients, latest(account, "bill")), [clients, account], { intervalMs: 10_000 });
  const job = useAsync(() => progressOf(clients, latest(account, "job")), [clients, account], { intervalMs: 10_000 });
  const pg = useAsync(() => breaker.getPlaygroundState(clients), [clients], { intervalMs: 15_000 });
  const [ticks, setTicks] = useState(readTicks);
  const tick = (id: string, v: boolean) => setTicks((t) => {
    const n = { ...t, [id]: v };
    try { window.localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* not remembered */ }
    return n;
  });
  const b = bill.data, j = job.data;
  // With a wallet the chains can answer (no payout yet = not done); without one, the step takes a tick.
  const chk = (v: boolean | undefined) => (account ? !!v : undefined);

  const TRACKS: Track[] = [
    {
      id: "setup", title: "0. Get set up", time: "2 minutes", why: "A wallet, a little test ETH for gas, and free tUSD on both chains.",
      steps: [
        { id: "wallet", title: "Connect a wallet", text: "Top right. No wallet? Create one with a passkey (Coinbase Smart Wallet), or use MetaMask, Rabby or another browser wallet.", auto: !!account },
        { id: "eth", title: "Get test ETH on Base Sepolia and Ethereum Sepolia", text: "A few thousandths of an ETH on each is plenty. Home links to the faucets.", to: "home", go: "Open Home", auto: !!setup?.ethB && setup.ethB > 0n && !!setup.ethS && setup.ethS > 0n },
        { id: "tusd", title: "Get tUSD on both chains", text: "One click each on Home: 100 tUSD, a test dollar with no value. Any step that needs more mints what you're short.", to: "home", go: "Open Home", auto: !!setup?.usdB && setup.usdB >= ENOUGH_TUSD && !!setup.usdS && setup.usdS >= ENOUGH_TUSD },
      ],
    },
    {
      id: "bill", title: "1. A payout that waits for a payment", time: "5 minutes", why: "You lock tUSD on Base Sepolia. It is released to the recipient once a payment is made on Ethereum Sepolia. In real use two different people do those two things. Here your one wallet plays both, so you sign for both.",
      steps: [
        { id: "bill-lock", title: "Create the payout", text: <>Choose <b>When a payment is made</b>. Leave the payer empty (that is you) and keep the demo payee. Read <b>Who is who</b>, then sign two steps: allow the gate to take the tUSD, then lock it.</>, to: "payouts/new", go: "Create a payout", auto: chk(b?.locked) },
        { id: "bill-settle", title: "Make the payment (as the payer)", text: <>On the same page, <b>Make it happen</b> makes the payment on Ethereum Sepolia: your wallet switches network, then signs approve and pay. This is the payer's step, which you do here only because you are playing the payer.</>, auto: chk(b?.triggered) },
        { id: "bill-proof", title: "Watch the proof and the payout land (nothing to sign)", text: "The timeline's third and fourth steps turn green together, usually seconds after the payment's block. Reactive Network recorded the proof and paid the recipient in the same step: nobody ran a bot and you sign nothing, not even a release", auto: chk(b?.proven) },
        { id: "bill-release", title: "Check the money arrived", text: "My payouts shows it as Paid automatically. The recipient's tUSD balance went up by the payout. Only if more than four payouts waited on the same event is a release click needed", to: "payouts", go: "My payouts", auto: chk(b?.paid) },
      ],
    },
    {
      id: "job", title: "2. A payout that waits for a job to end", time: "5 minutes", why: "The same, with a job instead of a payment. A job is a task an agent starts with money in escrow, and it ends one of three ways. Only the ending you choose releases the payout.",
      steps: [
        { id: "job-lock", title: "Create the payout", text: <>Choose <b>When a job ends a certain way</b> and <b>is recovered</b>. Review and lock.</>, to: "payouts/new", go: "Create a payout", auto: chk(j?.locked) },
        { id: "job-start", title: "Start the job", text: <>In <b>Make it happen</b>, start the job: 1 tUSD goes into escrow on Base Sepolia, for up to an hour.</>, auto: chk(j?.started) },
        { id: "job-end", title: "End it as recovered", text: "Pick Recovered. The page tells you before you sign whether an ending releases the payout: Completed never does.", auto: chk(j?.triggered) },
        { id: "job-release", title: "Check the money arrived", text: "Once the job ends the way you chose, the payout is sent in the same step as the proof", to: "payouts", go: "My payouts", auto: chk(j?.paid) },
      ],
    },
    {
      id: "freeze", title: "3. Freeze a vault on another chain", time: "12 minutes (10 of them waiting)", why: "The playground breaker is public: you trip it on Ethereum Sepolia, and a vault on Base Sepolia stops within seconds.",
      steps: [
        { id: "fz-deposit", title: "Put 1 tUSD in the playground vault", text: <>Open <b>Feel the freeze</b> under the playground and deposit. Withdraw once to see it works while open.</>, to: "freeze", go: "Open Freeze" },
        { id: "fz-trip", title: "Trip the breaker", text: "Give a reason and sign on Ethereum Sepolia. One trip every 5 minutes, for everyone.", to: "freeze", go: "Open Freeze", auto: pg.data?.frozen ? true : undefined },
        { id: "fz-try", title: "Try to withdraw", text: "The app simulates it and shows \"Frozen\". Your wallet is never asked to sign a step that would fail." },
        { id: "fz-unfreeze", title: "Unfreeze it", text: "Start the 10-minute timer, wait, then lift the freeze. Anyone may do both: lifting a freeze is local and slow on purpose." },
      ],
    },
    {
      id: "net", title: "4. Net debts", time: "5 minutes, plus the round's close", why: "Debts registered in a round net out on Reactive Lasna, and only the difference moves.",
      steps: [
        { id: "net-add", title: "Add a debt you owe", text: "Name a creditor (a second wallet of yours works) and an amount. The app deposits your collateral first if needed, then registers it.", to: "net", go: "Open Net" },
        { id: "net-close", title: "Close the round", text: "The clearer closes rounds, and anyone may once a round has been open an hour. Reactive Network then nets it." },
        { id: "net-see", title: "See what moved", text: "Read the round in the Epoch card: debts in, the netting, and each payment." },
      ],
    },
    {
      id: "check", title: "5. Check it yourself", time: "2 minutes", why: "Every result is an on-chain event you can open in an explorer.",
      steps: [
        { id: "ck-proofs", title: "Compare with the recorded runs", text: "Each recorded run lists every leg with its explorer link and how long it took.", to: "evidence", go: "Open Proofs" },
        { id: "ck-help", title: "Read the limits", text: "What Wrackline does not guarantee, in plain words.", to: "help", go: "Open Help" },
      ],
    },
  ];

  return (
    <div>
      <PageHead kicker="Guide" title="Use it end to end"
        lede="Six short tracks. Each step says where to go and what you'll see. Steps the app can check on the chains tick themselves; tick the others yourself. Everything runs on testnets with free test money." />
      <div className="guide">
        {TRACKS.map((t) => {
          const done = t.steps.filter((s) => s.auto ?? ticks[s.id]).length;
          return (
            <section key={t.id} className="card wide guide-track" aria-labelledby={`g-${t.id}`}>
              <header className="card-head">
                <h2 id={`g-${t.id}`}>{t.title}</h2>
                <span className="chip">{done} of {t.steps.length} · {t.time}</span>
              </header>
              <p className="muted">{t.why}</p>
              <ol className="gs-steps">
                {t.steps.map((s, i) => {
                  const isDone = s.auto ?? !!ticks[s.id];
                  return (
                    <li key={s.id} className={isDone ? "done" : ""}>
                      <span className="gs-check" aria-hidden="true">{isDone ? <Icon name="check" size={16} /> : i + 1}</span>
                      <div>
                        <h3>{s.title} <span className="sr-only">{isDone ? "(done)" : "(to do)"}</span></h3>
                        <div className="gs-body">
                          <p>{s.text}</p>
                          <div className="row">
                            {s.to && <a className="btn btn-sm" href={href(s.to)}>{s.go}</a>}
                            {s.auto === undefined && (
                              <label className="tick"><input type="checkbox" checked={!!ticks[s.id]} onChange={(e) => tick(s.id, e.target.checked)} /> Done</label>
                            )}
                            {s.auto !== undefined && <span className="muted small">{isDone ? "Checked on the chains." : "Ticks itself when the chains show it."}</span>}
                          </div>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          );
        })}
      </div>
    </div>
  );
}
