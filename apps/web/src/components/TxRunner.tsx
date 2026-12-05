import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { formatEther, type Address, type Hex } from "viem";
import type { Connector } from "wagmi";
import { CHAINS, getTransactionStatus, simulateTransaction, type ChainKey, type Clients, type PreparedTx } from "@wrackline/sdk";
import { useApp } from "../lib/context";
import { CHAIN_LABEL, errorText, fmtAmount, InputError } from "../lib/format";
import { harnessPolicyReasons } from "../lib/harness";
import { plainStep, type PlainCtx, type PlainStep, type Seg } from "../lib/plain";
import { ensureChain, sendPrepared, sentTxMismatches, walletErrorText } from "../wallet/ops";
import { GetTestEth } from "./GetTestEth";
import { Advanced, AddrChip, KV, TxLink } from "./ui";

type Phase = "waiting" | "simulating" | "funds" | "switching" | "wallet" | "pending" | "success" | "failed";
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

interface Reviewed { steps: PreparedTx[]; plain: PlainStep[]; key: string; confirm?: string; summary?: string; nowSeconds: number }

const POLL_MS = 3000;
const POLL_LIMIT_MS = 180_000;
/** Headroom on the gas estimate when checking the balance: fees move between the check and inclusion. */
const GAS_HEADROOM_PCT = 130n;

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
 * What the account is short of to pay for one step on its chain: the value plus the gas estimate at the current fee,
 * with headroom. Undefined when the balance covers it, or when it cannot be read (the wallet then shows the cost and
 * refuses on its own). A new wallet (a fresh Coinbase Smart Wallet) starts empty, so this is usually the first thing a
 * new user meets.
 */
export async function fundsShortfall(clients: Clients, tx: PreparedTx, from: Address, gasEstimate?: bigint): Promise<{ need: bigint; have: bigint; estimated: boolean } | undefined> {
  const c = clients[tx.chain];
  if (!c || typeof c.getBalance !== "function") return undefined;
  const balance = () => c.getBalance({ address: from });
  const have = await balance().catch(() => balance()).catch(() => undefined); // one retry: public RPCs rate-limit
  if (have === undefined) return undefined;
  let gasCost: bigint | undefined;
  if (gasEstimate !== undefined) {
    const fees = await c.estimateFeesPerGas().catch(() => undefined);
    const price = fees?.maxFeePerGas ?? (await c.getGasPrice().catch(() => undefined));
    if (price !== undefined) gasCost = (gasEstimate * price * GAS_HEADROOM_PCT) / 100n;
  }
  // Without a cost estimate, only an account that cannot cover the value plus one wei is known to be short.
  const need = tx.value + (gasCost ?? 1n);
  return have < need ? { need, have, estimated: gasCost !== undefined } : undefined;
}

/**
 * Runs prepared transactions through the user's wallet, one at a time and in order:
 *
 *   1. Review   the steps are built from the form and shown (what each does, what must be true) before anything is signed.
 *               The steps, the confirmation text and the summary are frozen at review time. If the form later builds
 *               anything different, the review is stale: sending is disabled, and the run re-checks before every send.
 *   2. Simulate each step against the chain as the connected account, in the browser, with a viem public client. A revert
 *               is decoded and the run stops there, so the wallet is never asked to sign something that would fail. The
 *               step must also be on the allowlist (the SDK's relay rules plus the app's harness rules).
 *   3. Fund     the account's balance on the step's chain must cover the value and the estimated gas. If it does not,
 *               the run stops with "Get test ETH" and the faucets, and nothing reaches the wallet.
 *   4. Send     the wallet switches chain (adding Reactive Lasna if it does not know it). Immediately before sending, the
 *               wallet's account and network are re-read and must still be the simulated account and the step's chain.
 *               The wallet (a browser extension, Coinbase Smart Wallet's popup, or a WalletConnect wallet) shows the
 *               transaction, signs and sends it. The app never holds a key.
 *   5. Confirm  the receipt is polled until it succeeds or reverts, and the transaction the chain holds under the hash is
 *               compared with the reviewed step. The next step simulates only after the previous one is mined, so
 *               approve-then-commit works. A step that timed out is checked again on a re-run before anything is resent.
 */
export function TxRunner(props: {
  label: string;
  build: (ctx: BuildContext) => PreparedTx[];
  /** If set, the user must tick this before running. Use for actions with no remote undo. */
  confirm?: string;
  /** Optional one-line, human-readable summary shown above the steps (for example the amount in token units). */
  summary?: string;
  danger?: boolean;
  /**
   * What the plain summary of each step needs beyond its calldata: the label the user typed for a key, the
   * commitment's amount and beneficiary, a vault's token (src/lib/plain.ts). The connected account is added here.
   */
  plain?: PlainCtx;
  /** Extra developer details for the same steps (ids, an SDK snippet), inside the runner's "Developer details". */
  details?: (steps: PreparedTx[]) => ReactNode;
  onDone?: () => void;
}) {
  const { clients, rules, config, connector, account, connect } = useApp();
  const [reviewed, setReviewed] = useState<Reviewed>();
  const [state, setState] = useState<StepState[]>([]);
  const [buildError, setBuildError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [confirmed, setConfirmed] = useState(false);
  const [running, setRunning] = useState(false);
  const [shortOn, setShortOn] = useState<ChainKey>();

  // A run is async and outlives the render that started it; it reads the current form and wallet through this ref.
  const latest = useRef({ props, account, connector });
  latest.current = { props, account, connector };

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
    setShortOn(undefined);
    try {
      const nowSeconds = Math.floor(Date.now() / 1000);
      const steps = props.build({ nowSeconds });
      const before = reviewed?.steps;
      focusSteps.current = true;
      // The plain sentences are read from the steps' calldata now and frozen with them, like the steps themselves.
      const ctx: PlainCtx = { ...props.plain, me: account, nowSeconds };
      const plain = steps.map((tx) => plainStep(tx, ctx));
      setReviewed({ steps, plain, key: reviewKey(steps, props.confirm, props.summary), confirm: props.confirm, summary: props.summary, nowSeconds });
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
    if (!r || !connector || !account) return;
    const from = account;
    const wallet: Connector = connector;
    setNotice(undefined);
    setShortOn(undefined);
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
        if (latest.current.account?.toLowerCase() !== from.toLowerCase() || latest.current.connector?.uid !== wallet.uid) {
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
        if (!sim.ok) { set(i, { phase: "failed", message: `This would fail: ${sim.revert?.message ?? sim.reasons.join("; ")}. Nothing was sent.` }); return; }

        const short = await fundsShortfall(clients, tx, from, sim.gasEstimate);
        if (short) {
          const sym = CHAINS[tx.chain].chain.nativeCurrency.symbol;
          set(i, { phase: "funds", message: short.estimated
            ? `Not enough ${sym} on ${CHAIN_LABEL[tx.chain]} to pay for this step: it needs about ${fmtAmount(short.need, 18, 12)} ${sym} and the account has ${fmtAmount(short.have, 18, 12)}. Get test ${sym}, then run again. Nothing was sent.`
            : `Not enough ${sym} on ${CHAIN_LABEL[tx.chain]} to pay for this step: the account has ${fmtAmount(short.have, 18, 12)} ${sym}. Get test ${sym}, then run again. Nothing was sent.` });
          setShortOn(tx.chain);
          return;
        }

        let hash: Hex;
        try {
          set(i, { phase: "switching" });
          await ensureChain(config, wallet, tx.chain);
          if (!stillReviewed(r)) {
            set(i, { phase: "failed", message: INPUTS_CHANGED });
            setNotice(INPUTS_CHANGED);
            setConfirmed(false);
            return;
          }
          set(i, { phase: "wallet" });
          hash = await sendPrepared(config, wallet, from, tx);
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
        <button className="btn" onClick={review} disabled={running} aria-describedby={buildError ? buildErrorId : undefined}>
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
                  <span className="step-n" aria-hidden="true">{i + 1}</span>
                  <div className="step-body">
                    <p className="step-chain">{steps.length > 1 ? `Step ${i + 1} of ${steps.length} · ` : ""}{CHAIN_LABEL[tx.chain]}</p>
                    <p className="step-plain"><PlainText segs={reviewed.plain[i]?.text ?? [tx.description]} /></p>
                    {reviewed.plain[i]?.note && <p className="step-note">{reviewed.plain[i]!.note}</p>}
                  </div>
                </div>
                {/* A live region: "Simulating…", "Confirm in your wallet…" and failures are announced (W-11). */}
                <div className="step-status" role="status" aria-live="polite" aria-atomic="true">
                  <PhaseText s={state[i]} />
                  {state[i]?.hash && <> · <TxLink chain={tx.chain} hash={state[i]!.hash!} /></>}
                </div>
              </li>
            ))}
          </ol>
          {shortOn && <GetTestEth chain={shortOn} account={account} />}
          <Advanced>
            {steps.map((tx, i) => (
              <div key={i} className="dev-step">
                <p className="dev-step-h">Step {i + 1}: what the SDK says</p>
                <p className="small">{tx.description}</p>
                {tx.requires.length > 0 && (
                  <>
                    <p className="dev-step-h">Checks before it can succeed</p>
                    <ul className="requires">{tx.requires.map((r) => <li key={r}>{r}</li>)}</ul>
                  </>
                )}
                <KV rows={[
                  ["Chain", `${CHAIN_LABEL[tx.chain]} (chain id ${tx.chainId})`],
                  ["To", <span className="mono small break">{tx.to}</span>],
                  ["Value", `${formatEther(tx.value)} ${CHAINS[tx.chain].chain.nativeCurrency.symbol} (${tx.value} wei)`],
                  ["Calldata", <span className="mono small break">{tx.data}</span>],
                ]} />
              </div>
            ))}
            {props.details?.(steps)}
          </Advanced>
          {stale && !running && <p className="error" role="alert">The form changed since this review, so these steps are no longer what it would send. Review again before sending.</p>}
          {notice && !stale && <p className="error" role="alert">{notice}</p>}
          {reviewed.confirm && !allDone && (
            <label className="confirm">
              <input type="checkbox" checked={confirmed} disabled={stale} onChange={(e) => setConfirmed(e.target.checked)} /> {reviewed.confirm}
            </label>
          )}
          {!account ? (
            <button className="btn" onClick={() => connect()}>Connect a wallet to send</button>
          ) : allDone ? (
            <p className="yes">Done. Every step is mined.</p>
          ) : (
            <button className={props.danger ? "btn btn-danger" : "btn btn-primary"} onClick={() => void run()} disabled={running || stale || (!!reviewed.confirm && !confirmed)}>
              {running ? "Running…" : `Simulate and send ${steps.length > 1 ? `${steps.length} transactions` : "1 transaction"}`}
            </button>
          )}
        </>
      )}
    </div>
  );
}

/** A plain sentence with its addresses as short, linked, copyable chips. */
function PlainText({ segs }: { segs: Seg[] }) {
  return <>{segs.map((g, i) => (typeof g === "string" ? g : <AddrChip key={i} chain={g.chain} address={g.addr} />))}</>;
}

function PhaseText({ s }: { s?: StepState }) {
  switch (s?.phase) {
    case "simulating": return <span className="muted">Simulating…</span>;
    case "switching": return <span className="muted">Switching wallet network…</span>;
    case "wallet": return <span className="muted">Confirm in your wallet…</span>;
    case "pending": return <span className="muted">Sent. Waiting for the receipt…</span>;
    case "success": return <span className="yes">Mined, succeeded.</span>;
    case "funds": return <span className="warn">{s.message}</span>;
    case "failed": return <span className="error">{s.message}</span>;
    default: return <span className="muted">Not sent.</span>;
  }
}
