import { useMemo, useState, type ReactNode } from "react";
import { isHex, parseEther, type Address, type Hex } from "viem";
import {
  CHAIN_BY_ID, DEPLOYMENTS, clearaObligationKey, commitmentIdOf, diagnoseWatch, getCommitmentById, prepareClaim, prepareCommit,
  prepareDepositToGate, prepareReclaim, talosSagaKey, type Commitment, type WatchOriginInfo,
} from "@wrackline/sdk";
import { ReactiveFunding } from "../components/Funding";
import { TxRunner } from "../components/TxRunner";
import { Addr, Badge, Card, Field, Findings, KV, ReadState, yes } from "../components/ui";
import { useApp } from "../lib/context";
import { amountSummary, errorText, fmtAmount, fmtDuration, fmtTime, InputError, parseAddress, parseAmount, parseBytes32, parseUint, withAmount } from "../lib/format";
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
        event and the gate releases. If the event never comes, the sponsor reclaims after the timelock. Commit before the event.
      </p>

      <div className="grid">
        <Card title={<>Watch and gate {d && <Badge status={d.severity} />}</>}>
          {d ? (
            <>
              <KV rows={[
                ["Watch (Lasna)", <Addr chain="lasna" address={s.watch} />],
                ["Gate (Base Sepolia)", <Addr chain="baseSepolia" address={s.gate} />],
                ["Active", yes(d.watch.active)],
                ["Events seen / releases requested", `${d.watch.counters.seen} / ${d.watch.counters.requested}`],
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
  const [result, setResult] = useState<Commitment>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const idOf = (): Hex => {
    const t = key.trim();
    if (isHex(t) && t.length === 66 && originIdx === "id") return t as Hex;
    const o = origins[Number(originIdx)];
    if (!o) throw new InputError("origin: pick one");
    return commitmentIdOf(o.chainId, o.emitter, keyFor(o, t));
  };

  const lookup = async () => {
    setError(undefined);
    setBusy(true);
    try {
      setResult(await getCommitmentById(clients, gate, idOf()));
    } catch (e) {
      setResult(undefined);
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Look up a commitment">
      <label className="field">
        <span className="field-label">Origin</span>
        <select value={originIdx} onChange={(e) => setOriginIdx(e.target.value)}>
          {origins.map((o, i) => <option key={i} value={String(i)}>{KIND_LABEL[o.kind] ?? `kind ${o.kind}`} ({o.emitter.slice(0, 8)}…)</option>)}
          <option value="id">I have the commitment id</option>
        </select>
      </label>
      <Field label={originIdx === "id" ? "Commitment id" : "Key (bytes32) or label"} value={key} onChange={setKey} placeholder={originIdx === "id" ? "0x…" : "e.g. run1, or 0x…"} />
      <button onClick={() => void lookup()} disabled={busy}>{busy ? "Reading…" : "Look up"}</button>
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
              ["Reclaim after", `${fmtTime(result.reclaimAfter)}${result.reclaimable ? " (now reclaimable)" : ""}`],
            ] as [string, ReactNode][]) : []),
          ]} />
          {result.status === "Funded" && (
            <TxRunner label="reclaim this commitment" build={() => {
              if (account && account.toLowerCase() !== result.sponsor.toLowerCase()) throw new InputError("Only the sponsor can reclaim. Connect the sponsor's wallet.");
              return [prepareReclaim(gate, result.commitmentId)];
            }} onDone={() => void lookup()} />
          )}
        </>
      )}
    </Card>
  );
}

function CommitForm({ gate, origins, minDelay, decimals, symbol, onDone }: { gate: Address; origins: WatchOriginInfo[]; minDelay: bigint; decimals: number; symbol: string; onDone: () => void }) {
  const { account } = useApp();
  const [originIdx, setOriginIdx] = useState("0");
  const [key, setKey] = useState("");
  const [beneficiary, setBeneficiary] = useState("");
  const [amount, setAmount] = useState("1");
  const [minOrigin, setMinOrigin] = useState("0");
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
      <Field label="Release only if the origin reports at least (origin units)" value={minOrigin} onChange={setMinOrigin} />
      <Field label="Reclaim after (minutes from now)" value={minutes} onChange={setMinutes} placeholder={String(minMinutes)} hint={`The gate requires at least ${fmtDuration(minDelay)}. A few extra minutes absorb clock drift.`} />
      <TxRunner label="commit (approve, then commit)" summary={withAmount("Commit a payout of", amountSummary(amount, decimals, symbol))} build={({ nowSeconds }) => {
        const o = origins[Number(originIdx)];
        if (!o) throw new InputError("origin: pick one");
        const mins = minutes.trim() ? Number(parseUint(minutes, "minutes")) : minMinutes;
        if (BigInt(mins * 60) < minDelay) throw new InputError(`reclaim: at least ${fmtDuration(minDelay)}`);
        return prepareCommit(gate, {
          originChainId: o.chainId, originContract: o.emitter, key: keyFor(o, key),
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
      <TxRunner label="fund the gate" build={() => {
        if (!/^\d+(\.\d+)?$/.test(eth.trim()) || Number(eth) <= 0) throw new InputError("amount: enter a positive ETH amount");
        return [prepareDepositToGate(gate, parseEther(eth.trim()))];
      }} />
      <p className="small muted">If a release could not be transferred directly, the gate escrows it for the beneficiary.</p>
      <TxRunner label="claim an escrowed payout" build={() => [prepareClaim(gate, TOKEN)]} onDone={onDone} />
    </div>
  );
}

