import { useId, useMemo, useState, type ReactNode } from "react";
import { isHex, parseEther, type Address, type Hex } from "viem";
import {
  ANY_OUTCOME, CHAIN_BY_ID, DEPLOYMENTS, TOPICS, clearaObligationKey, commitmentIdOf, diagnoseWatch, findProof, getCommitmentById, outcomeLabel,
  prepareClaim, prepareCommit, prepareDepositToGate, prepareReclaim, prepareRelease, talosSagaKey, type Commitment, type ProofSearch,
  type WatchOriginInfo,
} from "@wrackline/sdk";
import { ReactiveFunding } from "../components/Funding";
import { TxRunner } from "../components/TxRunner";
import { Addr, Badge, Card, Field, Findings, KV, ReadState, TxLink, yes } from "../components/ui";
import { useApp } from "../lib/context";
import { amountSummary, errorText, fmtAmount, fmtDuration, fmtTime, InputError, parseAddress, parseAmount, parseBytes32, parseNativeAmount, parseUint, withAmount } from "../lib/format";
import { prepareMintTestUsdc } from "../lib/harness";
import { readToken } from "../lib/token";
import { useAsync } from "../lib/useAsync";

const STACKS = {
  live: { label: "Live (Cleara + Talos origins)", watch: DEPLOYMENTS.live.lasna.watch, gate: DEPLOYMENTS.live.baseSepolia.gate },
  failureDemo: { label: "Failure demo (Run E)", watch: DEPLOYMENTS.failureDemo.lasna.watch, gate: DEPLOYMENTS.failureDemo.baseSepolia.gate },
} as const;
type StackKey = keyof typeof STACKS;

const KIND_LABEL: Record<number, string> = { 1: "Cleara settlement", 2: "Talos recovered", 3: "Talos rolled back" };
const TOKEN = DEPLOYMENTS.live.baseSepolia.talosTestUsdc;
/**
 * "Only this outcome" (audit C-13): which origin event may release a commitment. A Talos saga ends either recovered or
 * rolled back, and both events carry the same key, so "any" lets a rolled-back saga pay a commitment meant for recovery.
 */
export const OUTCOMES = {
  any: { label: "Any watched event for the key", topic0: ANY_OUTCOME },
  recovered: { label: "Only Talos SagaRecovered", topic0: TOPICS.talosSagaRecovered },
  rolledBack: { label: "Only Talos SagaRolledBack", topic0: TOPICS.talosSagaRolledBack },
} as const;
export type OutcomeKey = keyof typeof OUTCOMES;

/** The outcome's topic0 for a commitment on `origin`. A Talos outcome on a Cleara origin could never release it. */
export function outcomeFor(origin: WatchOriginInfo, key: OutcomeKey): Hex {
  if (key !== "any" && origin.kind === 1) throw new InputError("outcome: a Talos outcome can never release a Cleara commitment. Choose 'Any watched event'.");
  return OUTCOMES[key].topic0;
}

function OutcomeSelect({ value, onChange }: { value: OutcomeKey; onChange: (v: OutcomeKey) => void }) {
  const hintId = `${useId()}-hint`;
  return (
    <label className="field">
      <span className="field-label">Only this outcome</span>
      <select value={value} onChange={(e) => onChange(e.target.value as OutcomeKey)} aria-describedby={hintId}>
        {Object.entries(OUTCOMES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
      </select>
      <span className="field-hint" id={hintId}>Part of the commitment id. For a Talos saga, "Only SagaRecovered" stops a rolled-back saga from paying.</span>
    </label>
  );
}

/** Upper bound for one gate top-up (ETH on Base Sepolia) from the app. */
export const MAX_GATE_TOP_UP = parseEther("1");

/** A key is the origin event's topic1. Accept it raw, or derive it from a label with the origin's convention. */
export function keyFor(origin: WatchOriginInfo, input: string): Hex {
  const t = input.trim();
  if (!t) throw new InputError("key: enter a bytes32 key or a label");
  if (isHex(t)) return parseBytes32(t, "key");
  return origin.kind === 1 ? clearaObligationKey(t) : talosSagaKey(t);
}

export function ReleasePage() {
  const { clients, account } = useApp();
  const [stack, setStack] = useState<StackKey>("live");
  const s = STACKS[stack];
  // Keyed by stack: `diag.data` is only ever this stack's read, never the previous stack's while the new one loads or fails.
  const diag = useAsync(() => diagnoseWatch(clients, s.watch, s.gate), [clients, stack]);
  const token = useAsync(() => readToken(clients, TOKEN, account), [clients, account]);
  const d = diag.data;
  const origins = d?.watch.origins ?? [];

  return (
    <div>
      <div className="page-head">
        <h2>Release: pay out on a proven origin event</h2>
        <div className="row">
          <select value={stack} onChange={(e) => setStack(e.target.value as StackKey)} aria-label="stack">
            {Object.entries(STACKS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <ReadState loading={diag.loading} error={diag.error} updatedAt={diag.updatedAt} onRefresh={diag.refresh} />
        </div>
      </div>
      <p className="lede">
        A sponsor locks a payout on Base Sepolia against a future event on an origin chain. The watch on Reactive Lasna sees the
        event and the gate records a proof (<code>Proven</code>). Anyone then releases the payout against that proof. If the event
        never comes, the sponsor reclaims after the timelock. Commit before the event, and release promptly: from the reclaim
        time the sponsor can still take a funded commitment back.
      </p>

      {/* Keyed by stack (W-02): a switch remounts every form, so nothing typed or looked up for one stack carries over. */}
      <div className="grid" key={stack}>
        <Card title={<>Watch and gate {d && <Badge status={d.severity} />}</>}>
          {d ? (
            <>
              <KV rows={[
                ["Watch (Lasna)", <Addr chain="lasna" address={s.watch} />],
                ["Gate (Base Sepolia)", <Addr chain="baseSepolia" address={s.gate} />],
                ["Active", yes(d.watch.active)],
                ["Events seen / callbacks requested", `${d.watch.counters.seen} / ${d.watch.counters.requested}`],
                ["Payouts released (gate)", String(d.gate?.releasedCount ?? 0n)],
                ["Minimum reclaim delay", d.gate ? fmtDuration(d.gate.minReclaimDelaySeconds) : "?"],
              ]} />
              <h4>Origins it watches</h4>
              <ul className="plain">
                {origins.map((o, i) => (
                  <li key={i}>
                    {KIND_LABEL[o.kind] ?? `kind ${o.kind}`} on {CHAIN_BY_ID[Number(o.chainId)]?.chain.name ?? `chain ${o.chainId}`}{" "}
                    <Addr chain={CHAIN_BY_ID[Number(o.chainId)]?.key ?? "sepolia"} address={o.emitter} />
                  </li>
                ))}
              </ul>
              <Findings findings={d.findings} />
            </>
          ) : <p className="muted">Reading…</p>}
        </Card>

        <Card title="Watch funding (REACT)">
          {d ? <ReactiveFunding health={{ address: d.watch.watch, hasCode: d.watch.hasCode, balance: d.watch.balance, reserves: d.watch.reserves, debt: d.watch.debt, estimatedEventsRemaining: d.estimatedEventsRemaining }} role="watch" onDone={diag.refresh} /> : <p className="muted">Reading…</p>}
        </Card>

        <CommitmentLookup gate={s.gate} origins={origins} decimals={token.data?.decimals ?? 6} />

        <Card title="Commit a payout">
          {d ? <CommitForm gate={s.gate} origins={origins} minDelay={d.gate?.minReclaimDelaySeconds ?? 0n} decimals={token.data?.decimals ?? 6} symbol={token.data?.symbol ?? "tUSDC"} onDone={diag.refresh} /> : <p className="muted">Reading…</p>}
        </Card>

        <Card title="Test tokens and gate funding">
          <TokenTools gate={s.gate} balance={token.data?.balance} decimals={token.data?.decimals ?? 6} symbol={token.data?.symbol ?? "tUSDC"} onDone={token.refresh} />
        </Card>
      </div>
    </div>
  );
}

function CommitmentLookup({ gate, origins, decimals }: { gate: Address; origins: WatchOriginInfo[]; decimals: number }) {
  const { clients, account } = useApp();
  const [originIdx, setOriginIdx] = useState("0");
  const [key, setKey] = useState("");
  const [sponsor, setSponsor] = useState("");
  const [outcome, setOutcome] = useState<OutcomeKey>("any");
  const [result, setResult] = useState<Commitment>();
  const [search, setSearch] = useState<ProofSearch>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<"lookup" | "proof">();

  const idOf = (): Hex => {
    const t = key.trim();
    if (originIdx === "id") return parseBytes32(t, "commitment id");
    const o = origins[Number(originIdx)];
    if (!o) throw new InputError("origin: pick one");
    const who = parseAddress(sponsor || account || "", "sponsor");
    return commitmentIdOf(o.chainId, o.emitter, keyFor(o, t), who, outcomeFor(o, outcome));
  };

  const lookup = async () => {
    setError(undefined);
    setSearch(undefined);
    setBusy("lookup");
    try {
      setResult(await getCommitmentById(clients, gate, idOf()));
    } catch (e) {
      setResult(undefined);
      setError(e instanceof InputError ? e.message : errorText(e));
    } finally {
      setBusy(undefined);
    }
  };

  const findTheProof = async (c: Commitment) => {
    setError(undefined);
    setBusy("proof");
    try {
      setSearch(await findProof(clients, gate, c, { lookbackSeconds: 6 * 3600 }));
    } catch (e) {
      setSearch(undefined);
      setError(errorText(e));
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <Card title="Look up, release or reclaim a commitment">
      <label className="field">
        <span className="field-label">Origin</span>
        <select value={originIdx} onChange={(e) => setOriginIdx(e.target.value)}>
          {origins.map((o, i) => <option key={i} value={String(i)}>{KIND_LABEL[o.kind] ?? `kind ${o.kind}`} ({o.emitter.slice(0, 8)}…)</option>)}
          <option value="id">I have the commitment id</option>
        </select>
      </label>
      <Field label={originIdx === "id" ? "Commitment id" : "Key (bytes32) or label"} value={key} onChange={setKey} placeholder={originIdx === "id" ? "0x…" : "e.g. run1, or 0x…"} />
      {originIdx !== "id" && (
        <>
          <Field label="Sponsor (who sent the commit)" value={sponsor} onChange={setSponsor} placeholder={account ?? "0x…"} hint="Commitment ids are bound to the sponsor. Default: your connected wallet." />
          <OutcomeSelect value={outcome} onChange={setOutcome} />
        </>
      )}
      <button onClick={() => void lookup()} disabled={!!busy}>{busy === "lookup" ? "Reading…" : "Look up"}</button>
      {error && <p className="error">{error}</p>}
      {result && (
        <>
          <KV rows={[
            ["Commitment id", <span className="mono small">{result.commitmentId}</span>],
            ["Status", result.status],
            ...(result.exists ? ([
              ["Sponsor", <Addr chain="baseSepolia" address={result.sponsor} />],
              ["Beneficiary", <Addr chain="baseSepolia" address={result.beneficiary} />],
              ["Amount", fmtAmount(result.amount, decimals)],
              ["Released by", outcomeLabel(result.requiredTopic0)],
              ["Minimum origin amount", String(result.minOriginAmount)],
              ["Committed at sequence", String(result.createdSeq)],
              ["Reclaim after", `${fmtTime(result.reclaimAfter)}${result.reclaimable ? " (now reclaimable)" : ""}`],
            ] as [string, ReactNode][]) : []),
          ]} />
          {result.status === "Funded" && (
            <>
              <h4>Release</h4>
              <p className="small muted">
                The callback records a proof of the origin event; it does not pay. Find the proof recorded after this commit, then
                release. Anyone may release; the gate pays only the beneficiary above.
              </p>
              <button onClick={() => void findTheProof(result)} disabled={!!busy}>{busy === "proof" ? "Searching Proven events…" : "Find the proof"}</button>
              {search && <ProofResult gate={gate} commitment={result} search={search} onDone={() => void lookup()} />}
              <h4>Reclaim</h4>
              <TxRunner label="reclaim this commitment" build={() => {
                if (account && account.toLowerCase() !== result.sponsor.toLowerCase()) throw new InputError("Only the sponsor can reclaim. Connect the sponsor's wallet.");
                return [prepareReclaim(gate, result.commitmentId)];
              }} onDone={() => void lookup()} />
            </>
          )}
        </>
      )}
    </Card>
  );
}

/** The `Proven` proof found for a commitment, why each candidate cannot release it, and the Release button. */
export function ProofResult({ gate, commitment, search, onDone }: { gate: Address; commitment: Commitment; search: ProofSearch; onDone: () => void }) {
  const m = search.match;
  return (
    <div className="proof">
      {m ? (
        <>
          <KV rows={[
            ["Proof (event id)", <span className="mono small">{m.proof.eventId}</span>],
            ["Proven in", <TxLink chain="baseSepolia" hash={m.txHash} />],
            ["Outcome", outcomeLabel(m.proof.topic0).replace(/ only$/, "")],
            ["Origin amount (origin units)", String(m.proof.originAmount)],
            ["Proof sequence", `${m.proof.seq} (after the commit's ${commitment.createdSeq})`],
          ]} />
          <TxRunner label="release the payout" summary={`Release commitment ${commitment.commitmentId.slice(0, 10)}… to ${commitment.beneficiary}`}
            build={() => [prepareRelease(gate, commitment.commitmentId, m.proof.eventId)]} onDone={onDone} />
        </>
      ) : (
        <p className={search.complete ? "muted" : "error"}>
          {search.complete
            ? "No proof that can release this commitment exists yet. If the origin event has happened, its callback may still be in flight, or the watch or gate may be in debt (see the findings above)."
            : `No usable proof found in the last ${search.windows} log windows, and the search did not reach the commit. It may be older: this is not proof that there is none.`}
        </p>
      )}
      {search.candidates.filter((c) => c.blockers.length > 0).length > 0 && (
        <>
          <h4>Proofs for this key that cannot release it</h4>
          <ul className="plain">
            {search.candidates.filter((c) => c.blockers.length > 0).map((c) => (
              <li key={c.proof.eventId}><TxLink chain="baseSepolia" hash={c.txHash} />: {c.blockers.map((b) => `${b.code}: ${b.message}`).join(" ")}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function CommitForm({ gate, origins, minDelay, decimals, symbol, onDone }: { gate: Address; origins: WatchOriginInfo[]; minDelay: bigint; decimals: number; symbol: string; onDone: () => void }) {
  const { account } = useApp();
  const [originIdx, setOriginIdx] = useState("0");
  const [key, setKey] = useState("");
  const [beneficiary, setBeneficiary] = useState("");
  const [amount, setAmount] = useState("1");
  const [minOrigin, setMinOrigin] = useState("0");
  const [outcome, setOutcome] = useState<OutcomeKey>("any");
  const minMinutes = useMemo(() => Math.ceil(Number(minDelay) / 60) + 5, [minDelay]);
  const [minutes, setMinutes] = useState("");

  return (
    <div>
      <label className="field">
        <span className="field-label">Origin event</span>
        <select value={originIdx} onChange={(e) => setOriginIdx(e.target.value)}>
          {origins.map((o, i) => <option key={i} value={String(i)}>{KIND_LABEL[o.kind] ?? `kind ${o.kind}`} on {CHAIN_BY_ID[Number(o.chainId)]?.chain.name}</option>)}
        </select>
      </label>
      <Field label="Key (bytes32) or label" value={key} onChange={setKey} placeholder="a label you will use on the origin" hint="A label is hashed with the origin's convention (origins/origins.sh)." />
      <Field label="Beneficiary" value={beneficiary} onChange={setBeneficiary} placeholder={account ?? "0x…"} />
      <Field label="Payout (test USDC)" value={amount} onChange={setAmount} />
      <OutcomeSelect value={outcome} onChange={setOutcome} />
      <Field label="Release only if the origin reports at least (origin units)" value={minOrigin} onChange={setMinOrigin} />
      <Field label="Reclaim after (minutes from now)" value={minutes} onChange={setMinutes} placeholder={String(minMinutes)} hint={`The gate requires at least ${fmtDuration(minDelay)}. A few extra minutes absorb clock drift.`} />
      <TxRunner label="commit (approve, then commit)" summary={withAmount("Commit a payout of", amountSummary(amount, decimals, symbol))} build={({ nowSeconds }) => {
        const o = origins[Number(originIdx)];
        if (!o) throw new InputError("origin: pick one");
        if (!account) throw new InputError("Connect a wallet first: the commitment id is bound to the account that commits.");
        const mins = minutes.trim() ? Number(parseUint(minutes, "minutes")) : minMinutes;
        if (mins > 5_256_000) throw new InputError("reclaim: at most 10 years (5256000 minutes)");
        if (BigInt(mins * 60) < minDelay) throw new InputError(`reclaim: at least ${fmtDuration(minDelay)}`);
        return prepareCommit(gate, {
          originChainId: o.chainId, originContract: o.emitter, key: keyFor(o, key), sponsor: account,
          requiredTopic0: outcomeFor(o, outcome),
          beneficiary: parseAddress(beneficiary || account || "", "beneficiary"),
          token: TOKEN, amount: parseAmount(amount, decimals),
          minOriginAmount: minOrigin.trim() ? parseUint(minOrigin, "minimum origin amount") : 0n,
          // Relative to the review time, so rebuilding the same inputs to check the review is still current is identical.
          reclaimAfter: BigInt(nowSeconds + mins * 60),
        });
      }} onDone={onDone} />
    </div>
  );
}

function TokenTools({ gate, balance, decimals, symbol, onDone }: { gate: Address; balance?: bigint; decimals: number; symbol: string; onDone: () => void }) {
  const { account } = useApp();
  const [mint, setMint] = useState("100");
  const [eth, setEth] = useState("0.001");
  return (
    <div>
      <KV rows={[["Your wallet balance", balance === undefined ? "connect a wallet" : `${fmtAmount(balance, decimals)} ${symbol}`]]} />
      <Field label={`Mint ${symbol} to yourself (demo harness)`} value={mint} onChange={setMint} />
      <TxRunner label={`mint ${symbol}`} summary={withAmount("Mint", amountSummary(mint, decimals, symbol))} build={() => {
        if (!account) throw new InputError("Connect a wallet first.");
        return [prepareMintTestUsdc(account, parseAmount(mint, decimals))];
      }} onDone={onDone} />
      <Field label="Fund the gate's callbacks (ETH on Base Sepolia)" value={eth} onChange={setEth} />
      <TxRunner label="fund the gate" build={() => [prepareDepositToGate(gate, parseNativeAmount(eth, "ETH", MAX_GATE_TOP_UP))]} />
      <p className="small muted">If a release could not be transferred directly, the gate escrows it for the beneficiary.</p>
      <TxRunner label="claim an escrowed payout" build={() => [prepareClaim(gate, TOKEN)]} onDone={onDone} />
    </div>
  );
}

