import { LIMITS } from "@wrackline/sdk";
import { Card } from "../components/ui";
import { LINKS } from "../config";
import { PageHead } from "./common";

const WORDS: [string, string][] = [
  ["Payout", "tUSD you lock for someone on Base Sepolia. It is released only when something happens on another chain, and you can take it back after a time you choose if nothing does."],
  ["Trigger", "What a payout waits for: a bill settled on Ethereum Sepolia, or a job ending on Base Sepolia."],
  ["Bill", "A debt that a named debtor settles by paying a named creditor in tUSD, through the SettlementDesk. Each bill settles once."],
  ["Job", "A task an agent runs with funds in escrow on the SagaDesk. It ends recovered, rolled back or completed, and only the agent decides which (anyone may roll it back after its deadline)."],
  ["Proof", "Reactive Network's note on Base Sepolia that the trigger happened. With it, anyone can release the payout, and the sponsor can no longer take it back."],
  ["Release", "Sending the payout to its recipient. Any account may send it; it can only pay the recipient."],
  ["Take it back", "The sponsor's way out when no trigger came: after the deadline, and only while no proof is on the gate."],
  ["Freeze", "A circuit breaker. A decision on Ethereum Sepolia stops guarded vaults on other chains within seconds. Lifting it is local and waits out a timelock."],
  ["Netting round", "Debts registered together, each with its collateral locked. When the round closes, Reactive Network nets them and only the difference moves."],
  ["tUSD", "Wrackline's test dollar on both testnets. 6 decimals, no value, and anyone can mint up to 10,000 at a time."],
  ["REACT", "The fuel Reactive Network's contracts burn for each event they handle. The board warns before one runs out."],
];

/** What the words mean, who holds the keys, and what Wrackline does not guarantee. */
export function HelpPage() {
  return (
    <div>
      <PageHead kicker="Help" title="How it works, in plain words" lede="Everything in this app runs on public testnets with free test money. Nothing here has real value." />
      <div className="grid-two">
        <Card title="The words">
          <dl className="glossary">
            {WORDS.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}
          </dl>
        </Card>
        <div>
          <Card title="Who holds the keys">
            <ul className="plain">
              <li>You do. The app is a static page: it reads public RPCs and asks your wallet to sign. No server holds a key or signs anything.</li>
              <li>With Coinbase Smart Wallet your key is a passkey on your device, and Coinbase's window shows every transaction.</li>
              <li>With a browser wallet (MetaMask, Rabby, Brave and others) your extension holds the key and shows every transaction.</li>
              <li>Every step is simulated in your browser first and explained in plain words before your wallet is asked.</li>
            </ul>
          </Card>
          <Card title="What it does not guarantee">
            <ol className="limits">{LIMITS.map((l) => <li key={l.id}>{l.text}</li>)}</ol>
            <p className="small"><a href={LINKS.docs} target="_blank" rel="noreferrer">More in the docs</a></p>
          </Card>
        </div>
      </div>
    </div>
  );
}
