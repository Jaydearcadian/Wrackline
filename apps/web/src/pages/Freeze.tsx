import { useState, type ReactNode } from "react";
import type { Address, Hex } from "viem";
import { DEPLOYMENTS, breaker, type PreparedTx } from "@wrackline/sdk";
import { ReactiveFunding } from "../components/Funding";
import { TxRunner } from "../components/TxRunner";
import { Addr, Badge, Card, Field, Findings, KV, ReadState, TxLink, yes } from "../components/ui";
import { useApp } from "../lib/context";
import { amountSummary, fmtAmount, fmtDuration, fmtTime, InputError, parseAddress, parseAmount, parseBytes32, parseUint, short, withAmount } from "../lib/format";
import { prepareEmitMetric } from "../lib/harness";
import { readToken } from "../lib/token";
import { useAsync } from "../lib/useAsync";

const D = DEPLOYMENTS;
const ZERO = "0x0000000000000000000000000000000000000000" as Address;
export const FREEZE_STACKS = {
  decision: {
    label: "Guardian decision (Run G)", kind: "decision" as const,
    controller: D.breaker.sepolia.controller as Address | undefined, metric: undefined as Address | undefined,
    watch: D.breaker.lasna.watch, receiver: D.breaker.baseSepolia.receiver, vault: D.breaker.baseSepolia.vault, scope: D.breaker.scope as Hex,
  },
  detection: {
    label: "Automatic detection (Run H)", kind: "detection" as const,
    controller: undefined as Address | undefined, metric: D.detection.sepolia.metricEmitter as Address | undefined,
    watch: D.detection.lasna.watch, receiver: D.detection.baseSepolia.receiver, vault: D.detection.baseSepolia.vault, scope: D.detection.scope as Hex,
  },
};
type StackKey = keyof typeof FREEZE_STACKS;

export function FreezePage() {
  const { clients, account } = useApp();
  const [stack, setStack] = useState<StackKey>("decision");
  const s = FREEZE_STACKS[stack];

  // Keyed by stack and account (W-02): `r.data` is only ever the current stack's read. A superseded read is cancelled
  // before its second round of requests and its result is discarded.
  const r = useAsync(async (signal) => {
    const [diag, scope, vault, guardian, controller, metricOwner] = await Promise.all([
      breaker.diagnoseBreaker(clients, s.watch, s.kind),
      breaker.getScopeState(clients, s.receiver, s.scope),
      breaker.getGuardedVault(clients, s.vault, account),
      s.controller && account ? breaker.isGuardian(clients, s.controller, account) : Promise.resolve(undefined),
      s.controller ? breaker.getControllerState(clients, s.controller) : Promise.resolve(undefined),
      s.metric ? breaker.getEmitterOwner(clients, "sepolia", s.metric) : Promise.resolve(undefined),
    ]);
    signal.throwIfAborted();
    const token = await readToken(clients, vault.token, account);
    return { diag, scope, vault, guardian, controller, metricOwner, token };
  }, [clients, stack, account]);
  const d = r.data;
  const receiver = d?.diag.receivers.find((x) => x.receiver.toLowerCase() === s.receiver.toLowerCase());
  const dec = d?.token.decimals ?? 6;

  return (
    <div>
      <div className="page-head">
        <h2>Freeze: a cross-chain circuit breaker</h2>
        <div className="row">
          <select value={stack} onChange={(e) => setStack(e.target.value as StackKey)} aria-label="stack">
            {Object.entries(FREEZE_STACKS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <ReadState loading={r.loading} error={r.error} updatedAt={r.updatedAt} onRefresh={r.refresh} />
        </div>
      </div>
      <p className="lede">
        {stack === "decision"
          ? "A guardian trips a scope on Ethereum Sepolia. The watch on Reactive Lasna freezes it on Base Sepolia, where guarded contracts refuse withdrawals."
          : "A detector on Reactive Lasna watches a metric event on Ethereum Sepolia. A breach of its rule freezes the scope on Base Sepolia, with no human in the loop."}{" "}
        Freezing is fast and cross-chain. Unfreezing is local, guardian-only and timelocked. It contains damage; it does not prevent the event that caused it.
      </p>

      {d ? (
        // Keyed by stack (W-02): a switch remounts every form, so nothing typed for one stack carries over.
        <div className="grid" key={stack}>
          <Card title={<>Scope on Base Sepolia {d.scope.frozen ? <span className="badge badge-critical">Frozen</span> : <span className="badge badge-ok">Open</span>}</>}>
            <KV rows={[
              ["Scope", <span className="mono small" title={s.scope}>{short(s.scope)}</span>],
              ["Frozen (what guarded contracts see)", yes(d.scope.frozen, "yes", "no")],
              ["Frozen by", d.scope.frozen ? (d.scope.frozenDirectly ? "this scope" : "the GLOBAL scope") : "-"],
              ["Since", d.scope.frozenDirectly ? fmtTime(d.scope.since) : "-"],
              ["Origin transaction", d.scope.frozenDirectly && /[1-9a-f]/.test(d.scope.originTxHash.slice(2)) ? <TxLink chain="sepolia" hash={d.scope.originTxHash} /> : "-"],
              ["Unfreeze", d.scope.unfreezeReadyAt === 0n ? "none pending" : d.scope.unfreezeExecutable ? "ready to execute" : `pending, ready in ${fmtDuration(d.scope.unfreezeReadyAt - d.scope.chainTime)}`],
              ["Receiver", <Addr chain="baseSepolia" address={s.receiver} />],
              ["Local guardian", receiver ? <Addr chain="baseSepolia" address={receiver.guardian} /> : "?"],
              ["Guardian handover", !receiver ? "?" : receiver.pendingGuardian === ZERO ? "none pending" : <>pending to <Addr chain="baseSepolia" address={receiver.pendingGuardian} /> (not yet accepted)</>],
              ["Unfreeze delay", receiver ? fmtDuration(receiver.unfreezeDelaySeconds) : "?"],
              ["Trips received", receiver ? String(receiver.tripsReceived) : "?"],
            ]} />
          </Card>

          <Card title={<>Watch on Lasna <Badge status={d.diag.severity} /></>}>
            <KV rows={[
              ["Watch", <Addr chain="lasna" address={s.watch} />],
              ["Subscriptions", d.diag.watch.active ? yes(true, "active") : <span className="error">PAUSED: reacts to nothing until its owner resumes it</span>],
              [s.kind === "decision" ? "Decisions seen / freezes requested" : "Events seen / trips", `${d.diag.watch.seen} / ${d.diag.watch.fired}`],
              ["Skipped", String(d.diag.watch.skipped)],
              ["Destinations", d.diag.watch.destinations.map((x) => `${x.chainId}:${short(x.receiver)}`).join(", ") || "none"],
              ...(s.kind === "detection" ? ([
                ["Detector", d.diag.watch.latched ? <span className="error">latched: will not trip until re-armed</span> : <span className="yes">armed</span>],
                ["Rule: per-event cap", String(d.diag.watch.rule?.perEventCap ?? "?")],
                ["Rule: cumulative cap / window", `${d.diag.watch.rule?.cumulativeCap ?? "?"} / ${d.diag.watch.rule ? fmtDuration(d.diag.watch.rule.windowSeconds) : "?"}`],
                ["Window sum", String(d.diag.watch.windowSum ?? "?")],
                ["Metric source (Sepolia)", <Addr chain="sepolia" address={s.metric!} />],
                ["Metric source owner (the only emitter)", d.metricOwner ? <Addr chain="sepolia" address={d.metricOwner} /> : "?"],
              ] as [string, ReactNode][]) : ([
                ["Controller (Sepolia)", <Addr chain="sepolia" address={s.controller!} />],
                ["Controller owner", d.controller ? <Addr chain="sepolia" address={d.controller.owner} /> : "?"],
                ["You are a guardian", d.guardian === undefined ? "connect a wallet" : yes(d.guardian)],
              ] as [string, ReactNode][])),
            ]} />
            <Findings findings={d.diag.findings} />
          </Card>

          {s.kind === "decision" ? (
            <Card title="Trip (the decision)"><TripForm controller={s.controller!} vaultScope={s.scope} onDone={r.refresh} /></Card>
          ) : (
            <Card title="Exercise the detector">
              <MetricForm owner={d.metricOwner} defaultAmount={(d.diag.watch.rule?.perEventCap ?? 0n) + 1n} onDone={r.refresh} />
              <h4>Re-arm</h4>
              <p className="small muted">After handling a trip, the detector's owner re-arms it. Re-arming does not unfreeze anything.</p>
              <TxRunner label="re-arm the detector" build={() => [breaker.prepareRearmDetector(s.watch)]} onDone={r.refresh} />
            </Card>
          )}

          <Card title="Unfreeze (local, guardian only, timelocked)">
            <p className="small muted">Each chain unfreezes on its own. There is no cross-chain unfreeze, and a fresh trip cancels a pending unfreeze.</p>
            <TxRunner label="request unfreeze" build={() => [breaker.prepareRequestUnfreeze(s.receiver, s.scope)]} onDone={r.refresh} />
            <TxRunner label="execute unfreeze" build={() => [breaker.prepareExecuteUnfreeze(s.receiver, s.scope)]} onDone={r.refresh} />
            <TxRunner label="cancel a pending unfreeze" build={() => [breaker.prepareCancelUnfreeze(s.receiver, s.scope)]} onDone={r.refresh} />
          </Card>

          <Card title={<>Guarded vault {d.vault.frozen ? <span className="badge badge-critical">Withdrawals blocked</span> : <span className="badge badge-ok">Open</span>}</>}>
            <VaultForm vault={s.vault} token={d.vault.token} decimals={dec} symbol={d.token.symbol} balance={d.vault.balance} walletBalance={d.token.balance} onDone={r.refresh} />
          </Card>

          <Card title="Handover (two steps: propose, then accept)">
            <p className="small muted">
              Authority never moves in one transaction. The current holder proposes the next account; nothing changes until that
              account accepts from its own wallet.
            </p>
            {s.controller && d.controller && (
              <Handover
                title="Guardian controller ownership (Sepolia)"
                holderLabel="Owner" holder={d.controller.owner} pending={d.controller.pendingOwner} chain="sepolia"
                note="Accepting also revokes the previous owner's guardian role and makes the new owner a guardian."
                propose={(next) => breaker.prepareTransferOwnership(s.controller!, next)}
                accept={() => breaker.prepareAcceptOwnership(s.controller!)}
                onDone={r.refresh}
              />
            )}
            {receiver && (
              <Handover
                title="Receiver guardian (Base Sepolia)"
                holderLabel="Guardian" holder={receiver.guardian} pending={receiver.pendingGuardian} chain="baseSepolia"
                note="The guardian alone requests, executes and cancels unfreezes on this chain."
                propose={(next) => breaker.prepareProposeGuardian(s.receiver, next)}
                accept={() => breaker.prepareAcceptGuardian(s.receiver)}
                onDone={r.refresh}
              />
            )}
          </Card>

          <Card title="Watch funding (REACT)"><ReactiveFunding health={d.diag.watch.health} role={s.kind === "decision" ? "breaker watch" : "detector"} onDone={r.refresh} /></Card>
        </div>
      ) : (
        <p className="muted">{r.error ? "Could not read the breaker. Treat it as unverified." : "Reading…"}</p>
      )}
    </div>
  );
}

function TripForm({ controller, vaultScope, onDone }: { controller: Address; vaultScope: Hex; onDone: () => void }) {
  const [which, setWhich] = useState<"vault" | "global" | "label" | "raw">("vault");
  const [custom, setCustom] = useState("");
  const [reason, setReason] = useState("");
  const scopeOf = (): Hex => {
    if (which === "vault") return vaultScope;
    if (which === "global") return breaker.GLOBAL_SCOPE;
    if (which === "label") { if (!custom.trim()) throw new InputError("label: enter one"); return breaker.scopeOf(custom.trim()); }
    return parseBytes32(custom, "scope");
  };
  return (
    <div>
      <label className="field">
        <span className="field-label">Scope</span>
        <select value={which} onChange={(e) => setWhich(e.target.value as typeof which)}>
          <option value="vault">The demo vault's scope</option>
          <option value="global">GLOBAL: every guarded contract</option>
          <option value="label">From a label (keccak256)</option>
          <option value="raw">Raw bytes32</option>
        </select>
      </label>
      {(which === "label" || which === "raw") && <Field label={which === "label" ? "Label" : "Scope (bytes32)"} value={custom} onChange={setCustom} />}
      {which === "global" && <p className="error small">GLOBAL freezes every guarded contract on every destination chain.</p>}
      <Field label="Reason (recorded on-chain)" value={reason} onChange={setReason} placeholder="e.g. suspected exploit on the bridge" />
      <TxRunner
        label="trip the breaker"
        danger
        confirm={`I understand this freezes ${which === "global" ? "EVERY guarded contract" : "this scope"} on every destination chain, and there is no remote undo: each chain's guardian must unfreeze locally after a timelock.`}
        build={() => {
          if (!reason.trim()) throw new InputError("reason: say why, it is recorded on-chain");
          return [breaker.prepareTrip(controller, scopeOf(), reason.trim())];
        }}
        onDone={onDone}
      />
    </div>
  );
}

export function Handover(props: {
  title: string; holderLabel: string; holder: Address; pending: Address; chain: "sepolia" | "baseSepolia"; note: string;
  propose: (next: Address) => PreparedTx; accept: () => PreparedTx; onDone: () => void;
}) {
  const { account } = useApp();
  const [next, setNext] = useState("");
  const is = (a: Address) => !!account && account.toLowerCase() === a.toLowerCase();
  return (
    <div className="handover">
      <h4>{props.title}</h4>
      <KV rows={[
        [props.holderLabel, <Addr chain={props.chain} address={props.holder} />],
        ["Proposed", props.pending === ZERO ? "none" : <Addr chain={props.chain} address={props.pending} />],
      ]} />
      <p className="small muted">{props.note}</p>
      <Field label={`Step 1: propose the next ${props.holderLabel.toLowerCase()}`} value={next} onChange={setNext} placeholder="0x…" />
      <TxRunner label={`propose a new ${props.holderLabel.toLowerCase()}`} build={() => {
        if (!is(props.holder)) throw new InputError(`Only the current ${props.holderLabel.toLowerCase()} (${short(props.holder)}) can propose. Connect that wallet.`);
        return [props.propose(parseAddress(next, `next ${props.holderLabel.toLowerCase()}`))];
      }} onDone={props.onDone} />
      <TxRunner label={`step 2: accept as the new ${props.holderLabel.toLowerCase()}`} build={() => {
        if (props.pending === ZERO) throw new InputError("Nothing to accept: no handover is pending.");
        if (!is(props.pending)) throw new InputError(`Only the proposed account (${short(props.pending)}) can accept. Connect that wallet.`);
        return [props.accept()];
      }} onDone={props.onDone} />
    </div>
  );
}

function MetricForm({ owner, defaultAmount, onDone }: { owner?: Address; defaultAmount: bigint; onDone: () => void }) {
  const { account } = useApp();
  const [who, setWho] = useState("");
  const [amount, setAmount] = useState("");
  const isOwner = !!owner && !!account && owner.toLowerCase() === account.toLowerCase();
  return (
    <div>
      <p className="small muted">Demo harness: emit the metric event the detector watches. An amount over the per-event cap trips an armed detector.</p>
      <p className={`small ${account && owner && !isOwner ? "error" : "muted"}`}>
        Only the metric emitter's owner{owner ? ` (${short(owner)}, its deployer)` : ""} can emit: any other sender reverts NotOwner.
        {account && owner ? (isOwner ? " Your wallet is the owner." : " Your wallet is not the owner.") : ""}
      </p>
      <Field label="Account" value={who} onChange={setWho} placeholder={account ?? "0x…"} />
      <Field label="Amount (raw units)" value={amount} onChange={setAmount} placeholder={defaultAmount.toString()} />
      <TxRunner label="emit a metric event" danger confirm="I understand an over-cap amount freezes the detection scope on Base Sepolia, and only the local guardian can unfreeze it."
        build={() => {
          if (owner && account && !isOwner) throw new InputError(`Only the metric emitter's owner (${short(owner)}) can emit. Connect that wallet.`);
          return [prepareEmitMetric(parseAddress(who || account || "", "account"), amount.trim() ? parseUint(amount, "amount") : defaultAmount)];
        }} onDone={onDone} />
    </div>
  );
}

function VaultForm(props: { vault: Address; token: Address; decimals: number; symbol: string; balance?: bigint; walletBalance?: bigint; onDone: () => void }) {
  const [dep, setDep] = useState("10");
  const [wd, setWd] = useState("1");
  return (
    <div>
      <KV rows={[
        ["Vault", <Addr chain="baseSepolia" address={props.vault} />],
        ["Your vault balance", props.balance === undefined ? "connect a wallet" : `${fmtAmount(props.balance, props.decimals)} ${props.symbol}`],
        ["Your wallet balance", props.walletBalance === undefined ? "connect a wallet" : `${fmtAmount(props.walletBalance, props.decimals)} ${props.symbol}`],
      ]} />
      <Field label="Deposit (always open, even while frozen)" value={dep} onChange={setDep} />
      <TxRunner label="deposit (approve, then deposit)" summary={withAmount("Deposit", amountSummary(dep, props.decimals, props.symbol))} build={() => breaker.prepareGuardedDeposit(props.vault, props.token, parseAmount(dep, props.decimals))} onDone={props.onDone} />
      <Field label="Withdraw (refused while frozen)" value={wd} onChange={setWd} />
      <TxRunner label="withdraw" summary={withAmount("Withdraw", amountSummary(wd, props.decimals, props.symbol))} build={() => [breaker.prepareGuardedWithdraw(props.vault, parseAmount(wd, props.decimals))]} onDone={props.onDone} />
    </div>
  );
}
