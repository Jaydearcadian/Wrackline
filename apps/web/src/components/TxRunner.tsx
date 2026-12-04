import { useState } from "react";
import type { Hex } from "viem";
import { getTransactionStatus, simulateTransaction, type PreparedTx } from "@wrackline/sdk";
import { useApp } from "../lib/context";
import { CHAIN_LABEL, errorText, InputError } from "../lib/format";
import { ensureChain, sendPrepared, walletErrorText } from "../lib/wallet";
import { TxLink } from "./ui";

type Phase = "waiting" | "simulating" | "switching" | "wallet" | "pending" | "success" | "failed";
interface StepState { phase: Phase; hash?: Hex; message?: string }

const POLL_MS = 3000;
const POLL_LIMIT_MS = 180_000;

/**
 * Runs prepared transactions through the user's wallet, one at a time and in order:
 *
 *   1. Review   the steps are built from the form and shown (what each does, what must be true) before anything is signed.
 *   2. Simulate each step against the chain as the connected account. A revert is decoded and the run stops there, so
 *               the wallet is never asked to sign something that would fail. The step must also be on the allowlist.
 *   3. Send     the wallet switches chain (adding Reactive Lasna if it does not know it), shows the transaction, signs
 *               and sends it. The app never holds a key.
 *   4. Confirm  the receipt is polled until it succeeds or reverts. The next step simulates only after the previous one
 *               is mined, so approve-then-deposit works.
 */
export function TxRunner(props: {
  label: string;
  build: () => PreparedTx[];
  /** If set, the user must tick this before running. Use for actions with no remote undo. */
  confirm?: string;
  danger?: boolean;
  onDone?: () => void;
}) {
  const { clients, rules, provider, account, connect } = useApp();
  const [steps, setSteps] = useState<PreparedTx[]>();
  const [state, setState] = useState<StepState[]>([]);
  const [buildError, setBuildError] = useState<string>();
  const [confirmed, setConfirmed] = useState(false);
  const [running, setRunning] = useState(false);

  const review = () => {
    setBuildError(undefined);
    setConfirmed(false);
    try {
      const s = props.build();
      setSteps(s);
      setState(s.map(() => ({ phase: "waiting" })));
    } catch (e) {
      setSteps(undefined);
      setBuildError(e instanceof InputError ? e.message : `Could not prepare: ${errorText(e)}`);
    }
  };

  const set = (i: number, s: StepState) => setState((prev) => prev.map((p, j) => (j === i ? s : p)));

  const run = async () => {
    if (!steps || !provider || !account) return;
    setRunning(true);
    try {
      for (let i = 0; i < steps.length; i++) {
        if (state[i]?.phase === "success") continue;
        const tx = steps[i]!;
        set(i, { phase: "simulating" });
        let sim;
        try {
          sim = await simulateTransaction(clients, { chain: tx.chain, from: account, to: tx.to, data: tx.data, value: tx.value }, rules);
        } catch (e) {
          set(i, { phase: "failed", message: `Simulation could not run: ${errorText(e)}` });
          return;
        }
        if (!sim.allowed) { set(i, { phase: "failed", message: `Refused by the allowlist: ${sim.reasons.join("; ")}` }); return; }
        if (!sim.ok) { set(i, { phase: "failed", message: `Would revert: ${sim.revert?.message ?? sim.reasons.join("; ")}. Nothing was sent.` }); return; }

        let hash: Hex;
        try {
          set(i, { phase: "switching" });
          await ensureChain(provider, tx.chain);
          set(i, { phase: "wallet" });
          hash = await sendPrepared(provider, account, tx);
        } catch (e) {
          set(i, { phase: "failed", message: walletErrorText(e) });
          return;
        }

        set(i, { phase: "pending", hash });
        const deadline = Date.now() + POLL_LIMIT_MS;
        let final: "success" | "reverted" | undefined;
        while (Date.now() < deadline) {
          const st = await getTransactionStatus(clients, tx.chain, hash).catch(() => undefined);
          if (st?.status === "success" || st?.status === "reverted") { final = st.status; break; }
          await new Promise((r) => setTimeout(r, POLL_MS));
        }
        if (final === "success") set(i, { phase: "success", hash });
        else if (final === "reverted") { set(i, { phase: "failed", hash, message: "Mined but reverted. Open it in the explorer for details." }); return; }
        else { set(i, { phase: "failed", hash, message: "Still not mined after 3 minutes. It may yet land: check the explorer before retrying." }); return; }
      }
      props.onDone?.();
    } finally {
      setRunning(false);
    }
  };

  const allDone = state.length > 0 && state.every((s) => s.phase === "success");

  return (
    <div className={`txrunner${props.danger ? " danger" : ""}`}>
      <div className="txrunner-bar">
        <button onClick={review} disabled={running}>
          {steps ? "Re-check inputs" : `Review: ${props.label}`}
        </button>
        {buildError && <span className="error">{buildError}</span>}
      </div>
      {steps && (
        <>
          <ol className="steps">
            {steps.map((tx, i) => (
              <li key={i} className={`step step-${state[i]?.phase}`}>
                <div className="step-head">
                  <strong>{CHAIN_LABEL[tx.chain]}</strong> · {tx.description}
                  {tx.value > 0n && <span className="mono"> · value {tx.value.toString()} wei</span>}
                </div>
                {tx.requires.length > 0 && (
                  <ul className="requires">
                    {tx.requires.map((r) => <li key={r}>{r}</li>)}
                  </ul>
                )}
                <div className="step-status">
                  <PhaseText s={state[i]} />
                  {state[i]?.hash && <> · <TxLink chain={tx.chain} hash={state[i]!.hash!} /></>}
                </div>
              </li>
            ))}
          </ol>
          {props.confirm && !allDone && (
            <label className="confirm">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> {props.confirm}
            </label>
          )}
          {!account ? (
            <button onClick={() => void connect()}>Connect a wallet to send</button>
          ) : allDone ? (
            <p className="yes">Done. Every step is mined.</p>
          ) : (
            <button className={props.danger ? "btn-danger" : "btn-primary"} onClick={() => void run()} disabled={running || (!!props.confirm && !confirmed)}>
              {running ? "Running…" : `Simulate and send ${steps.length > 1 ? `${steps.length} transactions` : "1 transaction"}`}
            </button>
          )}
        </>
      )}
    </div>
  );
}

function PhaseText({ s }: { s?: StepState }) {
  switch (s?.phase) {
    case "simulating": return <span className="muted">Simulating…</span>;
    case "switching": return <span className="muted">Switching wallet network…</span>;
    case "wallet": return <span className="muted">Confirm in your wallet…</span>;
    case "pending": return <span className="muted">Sent. Waiting for the receipt…</span>;
    case "success": return <span className="yes">Mined, succeeded.</span>;
    case "failed": return <span className="error">{s.message}</span>;
    default: return <span className="muted">Not sent.</span>;
  }
}
