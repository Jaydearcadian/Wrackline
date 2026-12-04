import { useEffect, useId, useRef, useState } from "react";
import { formatEther, type Address, type Hex } from "viem";
import { CHAINS, getTransactionStatus, simulateTransaction, type ChainKey, type PreparedTx } from "@wrackline/sdk";
import { useApp } from "../lib/context";
import { CHAIN_LABEL, errorText, InputError } from "../lib/format";
import { harnessPolicyReasons } from "../lib/harness";
import { ensureChain, sendPrepared, sentTxMismatches, walletErrorText } from "../lib/wallet";
import { TxLink } from "./ui";

type Phase = "waiting" | "simulating" | "switching" | "wallet" | "pending" | "success" | "failed";
interface StepState {
  phase: Phase;
  hash?: Hex;
  message?: string;
  /** The account the step was simulated and sent as, and the nonce the simulation saw. Kept for a later status check. */
  from?: Address;
  nonce?: number;
  /** A hash was returned but its outcome is not known (timed out, or not found). A re-run checks it before sending. */
  unresolved?: boolean;
  /** The earlier hash was checked and is gone (dropped or replaced). The next run may send a new transaction. */
  resendOk?: boolean;
}

/** Passed to `build`. Builders that depend on the time use `nowSeconds` so a rebuild of the same inputs is identical. */
export interface BuildContext { nowSeconds: number }

interface Reviewed { steps: PreparedTx[]; key: string; confirm?: string; summary?: string; nowSeconds: number }

const POLL_MS = 3000;
const POLL_LIMIT_MS = 180_000;

export const INPUTS_CHANGED = "Inputs changed since review. Review again. Nothing was sent.";

/** What the wallet will be asked to sign, per step: chain, chain id, target, calldata and value. */
export function stepsFingerprint(steps: PreparedTx[]): string {
  return JSON.stringify(steps.map((s) => [s.chain, s.chainId, s.to.toLowerCase(), s.data.toLowerCase(), s.value.toString()]));
}

const reviewKey = (steps: PreparedTx[], confirm?: string, summary?: string) => JSON.stringify([stepsFingerprint(steps), confirm ?? null, summary ?? null]);

function liveKey(build: (ctx: BuildContext) => PreparedTx[], ctx: BuildContext, confirm?: string, summary?: string): string | undefined {
  try {
    return reviewKey(build(ctx), confirm, summary);
  } catch {
    return undefined;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Runs prepared transactions through the user's wallet, one at a time and in order:
 *
 *   1. Review   the steps are built from the form and shown (what each does, what must be true) before anything is signed.
 *               The steps, the confirmation text and the summary are frozen at review time. If the form later builds
 *               anything different, the review is stale: sending is disabled, and the run re-checks before every send.
 *   2. Simulate each step against the chain as the connected account. A revert is decoded and the run stops there, so
 *               the wallet is never asked to sign something that would fail. The step must also be on the allowlist.
 *   3. Send     the wallet switches chain (adding Reactive Lasna if it does not know it). Immediately before sending, the
 *               wallet's account and network are re-read and must still be the simulated account and the step's chain.
 *               The wallet shows the transaction, signs and sends it. The app never holds a key.
 *   4. Confirm  the receipt is polled until it succeeds or reverts, and the transaction the chain holds under the hash is
 *               compared with the reviewed step. The next step simulates only after the previous one is mined, so
 *               approve-then-deposit works. A step that timed out is checked again on a re-run before anything is resent.
 */
export function TxRunner(props: {
  label: string;
  build: (ctx: BuildContext) => PreparedTx[];
  /** If set, the user must tick this before running. Use for actions with no remote undo. */
  confirm?: string;
  /** Optional one-line, human-readable summary shown above the steps (for example the amount in token units). */
  summary?: string;
  danger?: boolean;
  onDone?: () => void;
}) {
  const { clients, rules, provider, account, connect } = useApp();
  const [reviewed, setReviewed] = useState<Reviewed>();
  const [state, setState] = useState<StepState[]>([]);
  const [buildError, setBuildError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [confirmed, setConfirmed] = useState(false);
  const [running, setRunning] = useState(false);

  // A run is async and outlives the render that started it; it reads the current form and account through this ref.
  const latest = useRef({ props, account });
  latest.current = { props, account };

  const live = reviewed ? liveKey(props.build, { nowSeconds: reviewed.nowSeconds }, props.confirm, props.summary) : undefined;
  const stale = !!reviewed && live !== reviewed.key;
  useEffect(() => {
    if (stale) setConfirmed(false);
  }, [stale]);

  // W-11: after a review, move focus to the steps so a keyboard or screen-reader user lands on what will be signed.
  const stepsRef = useRef<HTMLOListElement>(null);
  const focusSteps = useRef(false);
  useEffect(() => {
    if (reviewed && focusSteps.current) {
      focusSteps.current = false;
      stepsRef.current?.focus();
    }
  }, [reviewed]);
  const ids = useId();
  const buildErrorId = `${ids}-build-error`;

  const stillReviewed = (r: Reviewed) => {
    const p = latest.current.props;
    return liveKey(p.build, { nowSeconds: r.nowSeconds }, p.confirm, p.summary) === r.key;
  };

  const review = () => {
    setBuildError(undefined);
    setNotice(undefined);
    setConfirmed(false);
    try {
      const nowSeconds = Math.floor(Date.now() / 1000);
      const steps = props.build({ nowSeconds });
      const before = reviewed?.steps;
      focusSteps.current = true;
      setReviewed({ steps, key: reviewKey(steps, props.confirm, props.summary), confirm: props.confirm, summary: props.summary, nowSeconds });
      // An identical step whose earlier send is unresolved keeps its hash, so re-reviewing cannot cause a blind resend.
      setState((prev) => steps.map((tx, i) => {
        const p = prev[i];
        const same = before?.[i] && stepsFingerprint([before[i]!]) === stepsFingerprint([tx]);
        return p?.unresolved && same ? p : { phase: "waiting" };
      }));
    } catch (e) {
      setReviewed(undefined);
      setBuildError(e instanceof InputError ? e.message : `Could not prepare: ${errorText(e)}`);
    }
  };

  const set = (i: number, s: StepState) => setState((prev) => prev.map((p, j) => (j === i ? s : p)));

  const nonceUsed = async (chain: ChainKey, from?: Address, nonce?: number): Promise<boolean> => {
    if (!from || nonce === undefined) return false;
    try {
      return (await clients[chain].getTransactionCount({ address: from, blockTag: "latest" })) > nonce;
    } catch {
      return false;
    }
  };

  /** Poll `hash` on the step's chain until it is mined, and check it is the reviewed transaction. */
  const watch = async (i: number, tx: PreparedTx, hash: Hex, from: Address, nonce?: number): Promise<"success" | "stop"> => {
    set(i, { phase: "pending", hash, from, nonce });
    const deadline = Date.now() + POLL_LIMIT_MS;
    let seen = false;
    let compared = false;
    while (Date.now() < deadline) {
      const st = await getTransactionStatus(clients, tx.chain, hash).catch(() => undefined);
      if (st && st.status !== "not-found") seen = true;
      if (seen && !compared) {
        let diffs: string[] | undefined;
        try {
          diffs = sentTxMismatches(await clients[tx.chain].getTransaction({ hash }), tx, from);
        } catch {
          diffs = undefined; // could not read it yet; try again on the next poll
        }
        if (diffs) {
          compared = true;
          if (diffs.length) {
            set(i, { phase: "failed", hash, from, nonce, message: `The transaction on ${CHAIN_LABEL[tx.chain]} under this hash is not the one reviewed: ${diffs.join("; ")}. Stopped. Check your wallet's activity.` });
            return "stop";
          }
        }
      }
      if (st?.status === "success") { set(i, { phase: "success", hash }); return "success"; }
      if (st?.status === "reverted") { set(i, { phase: "failed", hash, message: "Mined but reverted. Open it in the explorer for details." }); return "stop"; }
      await sleep(POLL_MS);
    }
    set(i, {
      phase: "failed", hash, from, nonce, unresolved: true,
      message: seen
        ? "Still not mined after 3 minutes. It may yet land: check the explorer. Running again checks this transaction first and does not send a new one while it is pending."
        : `Not found on ${CHAIN_LABEL[tx.chain]} after 3 minutes. The wallet may have sent it on another network, or it was dropped or replaced. Check your wallet's activity. Running again checks this hash first.`,
    });
    return "stop";
  };

  /** A re-run of a step whose earlier send is unresolved: find out what happened to it before sending anything. */
  const resume = async (i: number, tx: PreparedTx, prev: StepState, from: Address): Promise<"success" | "stop" | "resend"> => {
    const hash = prev.hash!;
    set(i, { ...prev, phase: "pending", message: undefined });
    const st = await getTransactionStatus(clients, tx.chain, hash).catch(() => undefined);
    if (!st) { set(i, { ...prev, phase: "failed", message: "Could not check the earlier transaction. Nothing new was sent. Try again." }); return "stop"; }
    if (st.status === "success" || st.status === "pending") return watch(i, tx, hash, prev.from ?? from, prev.nonce);
    if (st.status === "reverted") return "resend"; // the earlier attempt had no effect
    const replaced = await nonceUsed(tx.chain, prev.from, prev.nonce);
    set(i, {
      ...prev, phase: "failed", resendOk: true,
      message: `${replaced
        ? "Another transaction from this account with the same nonce has been mined, so the wallet probably replaced this one (speed up or cancel)."
        : "The earlier transaction is no longer known to the network: it was probably dropped or replaced."} Check your wallet's activity. Nothing new was sent. Run again to send a new transaction anyway.`,
    });
    return "stop";
  };

  const run = async () => {
    const r = reviewed;
    if (!r || !provider || !account) return;
    const from = account;
    setNotice(undefined);
    setRunning(true);
    try {
      for (let i = 0; i < r.steps.length; i++) {
        const prev = state[i];
        if (prev?.phase === "success") continue;
        const tx = r.steps[i]!;
        const keep = prev?.unresolved ? prev : {};
        if (!stillReviewed(r)) {
          set(i, { ...keep, phase: "failed", message: INPUTS_CHANGED });
          setNotice(INPUTS_CHANGED);
          setConfirmed(false);
          return;
        }
        if (latest.current.account?.toLowerCase() !== from.toLowerCase()) {
          set(i, { ...keep, phase: "failed", message: "The connected account changed during the run. Nothing was sent. Review and run again." });
          return;
        }

        if (prev?.hash && prev.unresolved && !prev.resendOk) {
          const outcome = await resume(i, tx, prev, from);
          if (outcome === "success") continue;
          if (outcome === "stop") return;
        }

        set(i, { phase: "simulating" });
        let sim;
        try {
          sim = await simulateTransaction(clients, { chain: tx.chain, from, to: tx.to, data: tx.data, value: tx.value }, rules);
        } catch (e) {
          set(i, { phase: "failed", message: `Simulation could not run: ${errorText(e)}` });
          return;
        }
        if (!sim.allowed) { set(i, { phase: "failed", message: `Refused by the allowlist: ${sim.reasons.join("; ")}` }); return; }
        const policy = harnessPolicyReasons(tx, from);
        if (policy.length) { set(i, { phase: "failed", message: `Refused by the app's demo-harness policy: ${policy.join("; ")}. Nothing was sent.` }); return; }
        if (!sim.ok) { set(i, { phase: "failed", message: `Would revert: ${sim.revert?.message ?? sim.reasons.join("; ")}. Nothing was sent.` }); return; }

        let hash: Hex;
        try {
          set(i, { phase: "switching" });
          await ensureChain(provider, tx.chain);
          if (!stillReviewed(r)) {
            set(i, { phase: "failed", message: INPUTS_CHANGED });
            setNotice(INPUTS_CHANGED);
            setConfirmed(false);
            return;
          }
          set(i, { phase: "wallet" });
          hash = await sendPrepared(provider, from, tx);
        } catch (e) {
          set(i, { phase: "failed", message: walletErrorText(e) });
          return;
        }

        if ((await watch(i, tx, hash, from, sim.nonce)) !== "success") return;
      }
      latest.current.props.onDone?.();
    } finally {
      setRunning(false);
    }
  };

  const steps = reviewed?.steps;
  const allDone = state.length > 0 && state.every((s) => s.phase === "success");

  return (
    <div className={`txrunner${props.danger ? " danger" : ""}`}>
      <div className="txrunner-bar">
        <button onClick={review} disabled={running} aria-describedby={buildError ? buildErrorId : undefined}>
          {steps ? (stale ? "Review again" : "Re-check inputs") : `Review: ${props.label}`}
        </button>
        {buildError && <span className="error" role="alert" id={buildErrorId}>{buildError}</span>}
      </div>
      {reviewed && steps && (
        <>
          {reviewed.summary && <p className="summary">{reviewed.summary}</p>}
          <ol className="steps" ref={stepsRef} tabIndex={-1} aria-label={`Steps to ${props.label}`}>
            {steps.map((tx, i) => (
              <li key={i} className={`step step-${state[i]?.phase}`}>
                <div className="step-head">
                  <strong>{CHAIN_LABEL[tx.chain]}</strong> · {tx.description}
                  {tx.value > 0n && <span className="mono"> · value {formatEther(tx.value)} {CHAINS[tx.chain].chain.nativeCurrency.symbol} ({tx.value.toString()} wei)</span>}
                </div>
                {tx.requires.length > 0 && (
                  <ul className="requires">
                    {tx.requires.map((r) => <li key={r}>{r}</li>)}
                  </ul>
                )}
                {/* A live region: "Simulating…", "Confirm in your wallet…" and failures are announced (W-11). */}
                <div className="step-status" role="status" aria-live="polite" aria-atomic="true">
                  <PhaseText s={state[i]} />
                  {state[i]?.hash && <> · <TxLink chain={tx.chain} hash={state[i]!.hash!} /></>}
                </div>
              </li>
            ))}
          </ol>
          {stale && !running && <p className="error" role="alert">The form changed since this review, so these steps are no longer what it would send. Review again before sending.</p>}
          {notice && !stale && <p className="error" role="alert">{notice}</p>}
          {reviewed.confirm && !allDone && (
            <label className="confirm">
              <input type="checkbox" checked={confirmed} disabled={stale} onChange={(e) => setConfirmed(e.target.checked)} /> {reviewed.confirm}
            </label>
          )}
          {!account ? (
            <button onClick={() => void connect()}>Connect a wallet to send</button>
          ) : allDone ? (
            <p className="yes">Done. Every step is mined.</p>
          ) : (
            <button className={props.danger ? "btn-danger" : "btn-primary"} onClick={() => void run()} disabled={running || stale || (!!reviewed.confirm && !confirmed)}>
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
