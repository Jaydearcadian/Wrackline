import { useState } from "react";
import { breaker, DEPLOYMENTS } from "@wrackline/sdk";

type PlaygroundState = breaker.PlaygroundState;
import { StatusPill } from "../components/art";
import { TxRunner } from "../components/TxRunner";
import { Field } from "../components/ui";
import { useApp } from "../lib/context";
import { fmtAmount, InputError, parseAmount } from "../lib/format";
import { prepareMintTestUsdc } from "../lib/harness";
import { readToken } from "../lib/token";
import { useAsync } from "../lib/useAsync";
import { Timeline } from "./payouts/PayoutLive";

const P = DEPLOYMENTS.playground;

const mins = (s: bigint) => {
  const m = Math.max(0, Math.ceil(Number(s) / 60));
  return m <= 1 ? "under a minute" : `${m} minutes`;
};

/** The four-step story of a freeze, from the playground's state. */
function stepsOf(s: PlaygroundState | undefined) {
  const frozen = !!s?.frozen;
  const pending = !!s && s.unfreezeReadyAt > 0n;
  const ready = !!s && pending && s.nowBase >= s.unfreezeReadyAt;
  return [
    { id: "trip", by: "You sign, on Ethereum Sepolia", title: "Trip", text: frozen ? "Someone tripped the playground breaker on Ethereum Sepolia." : s?.next === "cooling-down" ? `The breaker was tripped recently. Next trip allowed in ${mins(s.nextTripAt - s.nowSepolia)}.` : "Anyone can trip it: one transaction on Ethereum Sepolia.", state: frozen ? "done" as const : "current" as const },
    { id: "frozen", by: "Automatic: nobody signs", auto: true, title: "Frozen on Base", text: frozen ? "Reactive Network carried the trip to Base Sepolia. The playground vault refuses withdrawals; deposits still work." : "Within seconds of the trip, the vault on Base Sepolia stops withdrawals.", state: frozen ? "done" as const : "todo" as const },
    { id: "timer", by: "One click, from any account", title: "Unfreeze timer", text: !frozen ? "Unfreezing is local to Base Sepolia and waits out a 10-minute timelock." : pending ? (ready ? "The timer has run out." : `Running: about ${mins(s!.unfreezeReadyAt - s!.nowBase)} left.`) : "Anyone can start the 10-minute timer.", state: pending ? (ready ? "done" as const : "current" as const) : frozen ? "current" as const : "todo" as const },
    { id: "open", by: "One click, from any account", title: "Open again", text: ready ? "Anyone can lift the freeze now." : "After the timer, one transaction lifts the freeze.", state: ready ? "current" as const : "todo" as const },
  ];
}

/**
 * Seconds from the trip to the freeze, from the two chains' own block timestamps: the tripper records the Ethereum
 * Sepolia time of the last trip, the receiver records the Base Sepolia time it froze. Undefined unless both belong to the
 * same, latest trip (a freeze older than the last trip, or a gap over ten minutes, is not shown as a latency).
 */
export function freezeLatency(s: PlaygroundState | undefined): number | undefined {
  if (!s || !s.frozen || s.trips === 0n || s.frozenAt === 0n) return undefined;
  const lastTrip = s.nextTripAt - BigInt(s.cooldownSeconds);
  const d = s.frozenAt - lastTrip;
  return d >= 0n && d <= 600n ? Number(d) : undefined;
}

function Stopwatch({ s }: { s: PlaygroundState | undefined }) {
  const lat = freezeLatency(s);
  return (
    <div className="stopwatch" role="status" aria-live="polite">
      <div className="sw-n">{lat === undefined ? "–" : lat}<small>{lat === undefined ? "" : " s"}</small></div>
      <div className="sw-t">
        {lat !== undefined ? <><b>Frozen {lat === 0 ? "in the same second as" : `${lat} s after`} the trip.</b> The two times are block timestamps, read from the chains: the trip on Ethereum Sepolia, the freeze on Base Sepolia. They leave out the time to get your trip into a block.</>
          : s?.frozen ? <><b>The vault is frozen.</b> This freeze was not from the latest trip, so no timing is shown.</>
          : <><b>Stopwatch.</b> Trip the breaker and the time from your trip to the freeze appears here, read from the two chains.</>}
      </div>
    </div>
  );
}

/** The public playground breaker: anyone trips it, watches the freeze land, and unfreezes it after the timelock. */
export function Playground() {
  const { clients, account } = useApp();
  const r = useAsync(() => breaker.getPlaygroundState(clients, account ? { account } : {}), [clients, account], { intervalMs: 6000 });
  const tok = useAsync(() => readToken(clients, DEPLOYMENTS.live.baseSepolia.testUsd, account), [clients, account]);
  const s = r.data;
  const [reason, setReason] = useState("trying the breaker");
  const [amt, setAmt] = useState("1.00");
  const balance = s?.balance ?? 0n;
  const wallet = tok.data?.balance;

  return (
    <section className="card wide playground" aria-labelledby="pg-h">
      <header className="card-head">
        <h2 id="pg-h">Try it: the playground breaker</h2>
        {s ? (s.frozen ? <StatusPill status="critical">Frozen</StatusPill> : <StatusPill status="ok">Open</StatusPill>) : r.error ? <StatusPill status="unknown">Unverified</StatusPill> : null}
      </header>
      <p>Freeze a vault yourself. You sign one transaction on Ethereum Sepolia. Reactive Network then freezes the vault on Base Sepolia by itself, and you sign nothing for that part. The breaker is public and separate from the live breakers.</p>
      <ol className="steps2">
        <li><b>Deposit</b> 1 tUSD into the playground vault (below).</li>
        <li><b>Trip</b> the breaker: one signature.</li>
        <li><b>Watch</b> the stopwatch fill in.</li>
        <li><b>Try to withdraw.</b> It is refused, and your wallet is never asked.</li>
        <li><b>Unfreeze:</b> start the timer, wait, lift it. Anyone can.</li>
      </ol>
      <Stopwatch s={s} />
      {r.error && !s && <p className="error small">Couldn't read the playground: {r.error.slice(0, 140)}. We won't call it open.</p>}
      <Timeline steps={stepsOf(s)} label="The playground freeze, step by step" />

      {s && (s.next === "trip" || s.next === "cooling-down") && (
        <div className="make">
          <h3>Trip the breaker</h3>
          <Field label="Reason (public, on-chain)" value={reason} onChange={setReason} hint="Up to 120 characters." />
          {s.next === "cooling-down" && <p className="warn small">Cooling down: one trip every 5 minutes, so nobody can spam it. Next trip in {mins(s.nextTripAt - s.nowSepolia)}.</p>}
          <TxRunner label="trip the playground breaker" onDone={r.refresh} build={() => {
            if (!reason.trim()) throw new InputError("reason: say why, in a few words");
            return [breaker.preparePlaygroundTrip(P.sepolia.tripper, reason.trim())];
          }} />
        </div>
      )}
      {s?.next === "request-unfreeze" && (
        <div className="make">
          <h3>Start the unfreeze timer</h3>
          <TxRunner label="start the 10-minute unfreeze timer" onDone={r.refresh} build={() => [breaker.preparePlaygroundUnfreeze(P.baseSepolia.guardian, "request")]} />
        </div>
      )}
      {s?.next === "unfreeze" && (
        <div className="make">
          <h3>Unfreeze</h3>
          <TxRunner label="unfreeze the playground vault" onDone={r.refresh} build={() => [breaker.preparePlaygroundUnfreeze(P.baseSepolia.guardian, "execute")]} />
        </div>
      )}

      <details className="advanced" open>
        <summary>Test the vault: deposit, then try to withdraw</summary>
        <div className="advanced-body">
          <p className="small">You have {fmtAmount(balance, 6)} tUSD in the playground vault{wallet !== undefined ? ` and ${fmtAmount(wallet, 6)} tUSD in your wallet` : ""}. Withdrawing while it is frozen is simulated first, refused with "Frozen", and your wallet is never asked.</p>
          <Field label="Amount (tUSD)" value={amt} onChange={setAmt} inputMode="decimal" />
          <div className="grid-two tight">
            <TxRunner label="deposit into the playground vault" plain={{ vaultToken: DEPLOYMENTS.live.baseSepolia.testUsd }} onDone={() => { r.refresh(); tok.refresh(); }} build={() => {
              if (!account) throw new InputError("Connect a wallet first.");
              const a = parseAmount(amt, 6);
              const shortBy = wallet !== undefined && wallet < a ? a - wallet : 0n;
              return [...(shortBy > 0n ? [prepareMintTestUsdc(account, shortBy, "baseSepolia")] : []), ...breaker.prepareGuardedDeposit(P.baseSepolia.vault, DEPLOYMENTS.live.baseSepolia.testUsd, a)];
            }} />
            <TxRunner label="withdraw from the playground vault" plain={{ vaultToken: DEPLOYMENTS.live.baseSepolia.testUsd }} onDone={() => { r.refresh(); tok.refresh(); }}
              build={() => [breaker.prepareGuardedWithdraw(P.baseSepolia.vault, parseAmount(amt, 6))]} />
          </div>
        </div>
      </details>
    </section>
  );
}
