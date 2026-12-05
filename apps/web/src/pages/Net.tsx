import { useMemo, useState } from "react";
import type { Address } from "viem";
import { DEPLOYMENTS, clearing, type PreparedTx } from "@wrackline/sdk";
import { Addr, Badge, Card, Field, Findings, KV, ReadState, yes } from "../components/ui";
import { PageHead } from "./common";
import { useApp } from "../lib/context";
import { errorText, fmtAmount, fmtTime, InputError, parseAmount, parseUint, short } from "../lib/format";
import { readToken } from "../lib/token";
import { useAsync } from "../lib/useAsync";

const C = DEPLOYMENTS.clearing;
const LEDGER = C.baseSepolia.ledger;
const VAULT = C.baseSepolia.vault;
const ENGINE = C.lasna.engine;

type Ob = Pick<clearing.Obligation, "debtor" | "creditor" | "amount">;

/**
 * Parse scratchpad lines `debtor, creditor, amount` (amount in token units). Debtor and creditor may be any label: the
 * preview is pure arithmetic and never touches the chain.
 */
export function parseScratch(text: string, decimals: number): Ob[] {
  const out: Ob[] = [];
  text.split("\n").forEach((line, i) => {
    const t = line.trim();
    if (!t || t.startsWith("#")) return;
    const parts = t.split(/[,\s]+/).filter(Boolean);
    if (parts.length !== 3) throw new InputError(`line ${i + 1}: expected "debtor, creditor, amount"`);
    const [debtor, creditor, amount] = parts as [string, string, string];
    if (debtor.toLowerCase() === creditor.toLowerCase()) throw new InputError(`line ${i + 1}: debtor and creditor are the same`);
    out.push({ debtor: debtor as Address, creditor: creditor as Address, amount: parseAmount(amount, decimals, `line ${i + 1} amount`) });
  });
  return out;
}

const REFUSAL_TEXT: Record<clearing.ClearingRefusal, string> = {
  NoObligations: "no obligations",
  TooManyObligations: "too many obligations for one epoch",
  TooManyParticipants: "too many distinct participants for one epoch",
  AmountOutOfRange: "an amount is zero or above 2^128-1",
  InvalidParty: "a debtor owes itself or a party is the zero address",
  AmountTooSmall: "an amount is below the ledger's minimum",
};

/** One line on why the stack would not clear these obligations, or undefined if it would. */
export function refusalText(p: clearing.ClearingPreview): string | undefined {
  if (p.ok || !p.reason) return undefined;
  return p.refusedBy === "ledger"
    ? `The ledger would refuse these registrations: ${REFUSAL_TEXT[p.reason]}.`
    : `The engine would FAIL this epoch (${REFUSAL_TEXT[p.reason]}): nothing moves and every lock is returned.`;
}

export function NetPage() {
  const { clients, account } = useApp();
  const r = useAsync(async (signal) => {
    const [ledger, diag] = await Promise.all([clearing.getLedgerState(clients, LEDGER), clearing.diagnoseClearing(clients, ENGINE, { ledger: LEDGER, vault: VAULT })]);
    signal.throwIfAborted();
    const token = await readToken(clients, ledger.token, account);
    return { ledger, diag, token };
  }, [clients, account]);
  const d = r.data;
  const dec = d?.token.decimals ?? 6;

  return (
    <div>
      <PageHead kicker="Net" title="Reactive multilateral clearing"
        lede={<>Debtors lock collateral and register what they owe on Base Sepolia. When the epoch closes, the engine on Reactive Lasna nets every obligation and the vault moves only the net. <span className="soon">Soon</span> Writing from this app comes later: this page reads the live ledger and engine.</>}>
        <ReadState loading={r.loading} error={r.error} updatedAt={r.updatedAt} onRefresh={r.refresh} />
      </PageHead>
      {d ? (
        <div className="grid-two">
          <Card title="Ledger (Base Sepolia)">
            <KV rows={[
              ["Ledger", <Addr chain="baseSepolia" address={LEDGER} />],
              ["Settlement vault", d.ledger.vaultBound ? <Addr chain="baseSepolia" address={d.ledger.vault} /> : <span className="error">not bound: registration is impossible until the deployer calls bindVault</span>],
              ["Open epoch", String(d.ledger.currentEpoch)],
              ["Obligations in it", `${d.ledger.currentEpochCount} of max ${d.ledger.maxObligationsPerEpoch}`],
              ["Participants in it", `${d.ledger.currentEpochParticipants} of max ${d.ledger.maxParticipants}`],
              ["Smallest obligation", `${fmtAmount(d.ledger.minAmount, dec)} ${d.token.symbol}`],
              ["Clearer (may close)", <Addr chain="baseSepolia" address={d.ledger.clearer} />],
              ["Anyone may close from", d.ledger.openClosableAt === 0n ? "- (empty epoch)" : fmtTime(d.ledger.openClosableAt)],
              ["Token", <><Addr chain="baseSepolia" address={d.ledger.token} /> {d.token.symbol}</>],
            ]} />
          </Card>

          <Card title="Engine (Lasna)" actions={<Badge status={d.diag.severity} />}>
            <KV rows={[
              ["Engine", <Addr chain="lasna" address={ENGINE} />],
              ["Settles into", <Addr chain="baseSepolia" address={d.diag.engine.vault} />],
              ["Events seen", String(d.diag.engine.seen)],
              ["Epochs cleared / failed", `${d.diag.engine.epochsCleared} / ${d.diag.engine.epochsFailed}`],
              ["Participant cap", d.diag.engine.maxParticipants === null ? "?" : String(d.diag.engine.maxParticipants)],
              ["REACT debt", d.diag.engine.health.debt > 0n ? <span className="error">{fmtAmount(d.diag.engine.health.debt, 18)}: hears nothing until repaid</span> : "0"],
              ["Events it can pay for (estimate)", String(d.diag.engine.health.estimatedEventsRemaining)],
            ]} />
            <Findings findings={d.diag.findings} />
          </Card>

          <EpochView currentEpoch={d.ledger.currentEpoch} ledger={d.ledger} decimals={dec} symbol={d.token.symbol} />

          <Scratchpad decimals={dec} ledger={d.ledger} engineMax={d.diag.engine.maxParticipants} />
        </div>
      ) : (
        <p className="muted">{r.error ? "Couldn't read the clearing stack. We won't call it healthy." : "Reading…"}</p>
      )}
    </div>
  );
}

function EpochView({ currentEpoch, ledger, decimals, symbol }: { currentEpoch: bigint; ledger: clearing.LedgerState; decimals: number; symbol: string }) {
  const { clients, account } = useApp();
  const [epochText, setEpochText] = useState(currentEpoch > 0n ? String(currentEpoch - 1n) : String(currentEpoch));
  const [hours, setHours] = useState("2");
  const [fromBlock, setFromBlock] = useState("");
  const [toBlock, setToBlock] = useState("");
  const [loaded, setLoaded] = useState<{ epoch: bigint; engine: clearing.EngineEpochState; obs: Awaited<ReturnType<typeof clearing.getEpochObligations>>; settlement: clearing.SettlementView }>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setError(undefined);
    setBusy(true);
    try {
      const epoch = parseUint(epochText, "epoch");
      const engine = await clearing.getEngineEpoch(clients, ENGINE, epoch);
      const floor = fromBlock.trim() ? parseUint(fromBlock, "from block") : C.ledgerDeployedAtBlock;
      const obs = await clearing.getEpochObligations(clients, LEDGER, epoch, {
        lookbackSeconds: Number(hours) > 0 ? Number(hours) * 3600 : 7200,
        fromBlock: floor > C.ledgerDeployedAtBlock ? floor : C.ledgerDeployedAtBlock,
        ...(toBlock.trim() ? { toBlock: parseUint(toBlock, "to block") } : {}),
      });
      const preview = clearing.previewClearing(obs.obligations);
      const accounts = [...new Set([...preview.net.keys(), ...(account ? [account] : [])].map((a) => a.toLowerCase()))] as Address[];
      const settlement = await clearing.getSettlement(clients, VAULT, epoch, accounts);
      setLoaded({ epoch, engine, obs, settlement });
    } catch (e) {
      setError(e instanceof InputError ? e.message : errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const preview = useMemo(() => (loaded ? clearing.previewClearing(loaded.obs.obligations, { maxParticipants: ledger.maxParticipants, maxObligations: ledger.maxObligationsPerEpoch, minAmount: ledger.minAmount }) : undefined), [loaded, ledger]);
  const st = loaded?.settlement;
  const status = !loaded || !st ? undefined
    : loaded.engine.failed ? <span className="error">failed: nothing was netted; every lock is returned</span>
    : st.settled ? yes(true, "settled: net moved, locks returned")
    : st.unwound ? <span className="muted">unwound: every lock returned, nothing netted</span>
    : st.unwindable ? <span className="error">settlement deadline passed: anyone may unwind it</span>
    : st.closedAt === 0n ? <span className="muted">open (registering)</span>
    : <span className="muted">closed, waiting for the settlement (unwindable from {fmtTime(st.unwindableAt)})</span>;

  return (
    <Card title="Epoch">
      <div className="row wrap">
        <Field label="Epoch" value={epochText} onChange={setEpochText} />
        <Field label="Look back (hours)" value={hours} onChange={setHours} hint="Base's public RPC returns 200 blocks (~40 s) per log query, so long look-backs are slow." />
        <Field label="From block (optional)" value={fromBlock} onChange={setFromBlock} placeholder={String(C.ledgerDeployedAtBlock)} />
        <Field label="To block (optional)" value={toBlock} onChange={setToBlock} placeholder="latest" />
      </div>
      <button onClick={() => void load()} disabled={busy}>{busy ? "Reading logs…" : "Load epoch"}</button>
      {error && <p className="error">{error}</p>}
      {loaded && preview && st && (
        <>
          <KV rows={[
            ["Status", status],
            ["Engine: obligations seen / announced", `${loaded.engine.obligationsSeen} / ${loaded.engine.closeSeen ? loaded.engine.announcedCount : "not closed yet"}`],
            ["Engine: finalised", loaded.engine.cleared ? yes(true, loaded.engine.failed ? "yes (FAILED)" : "yes") : loaded.engine.waiting ? <span className="muted">waiting for obligations to arrive</span> : yes(false)],
            ["Vault: closed at", st.closedAt === 0n ? "-" : fmtTime(st.closedAt)],
            ["Obligations found in logs", `${loaded.obs.obligations.length} of ${loaded.obs.expected}${loaded.obs.complete ? "" : " (incomplete: widen the look-back or set blocks)"}`],
            ["Gross owed", `${fmtAmount(preview.gross, decimals)} ${symbol}`],
            ["Moved after netting", `${fmtAmount(preview.moved, decimals)} ${symbol}`],
          ]} />
          {refusalText(preview) && <p className="error small">{refusalText(preview)}</p>}
          {loaded.obs.obligations.length > 0 && (
            <table className="table">
              <thead><tr><th>#</th><th>Debtor</th><th>Creditor</th><th>Amount</th></tr></thead>
              <tbody>
                {loaded.obs.obligations.map((o) => (
                  <tr key={String(o.seq)}><td>{String(o.seq)}</td><td><Addr chain="baseSepolia" address={o.debtor} /></td><td><Addr chain="baseSepolia" address={o.creditor} /></td><td className="mono">{fmtAmount(o.amount, decimals)}</td></tr>
                ))}
              </tbody>
            </table>
          )}
          <h4>Net payments {st.settled ? "(settled)" : loaded.engine.failed ? "(none: the epoch failed)" : "(expected)"}</h4>
          <Payments payments={loaded.engine.failed ? [] : preview.payments} decimals={decimals} />
          {st.balances.length > 0 && (
            <>
              <h4>Collateral now: free / locked in this epoch</h4>
              <ul className="plain">{st.balances.map((b) => <li key={b.account}><Addr chain="baseSepolia" address={b.account} /> <span className="mono">{fmtAmount(b.balance, decimals)}</span> free / <span className="mono">{fmtAmount(b.locked, decimals)}</span> locked</li>)}</ul>
            </>
          )}
        </>
      )}
    </Card>
  );
}

function Payments({ payments, decimals }: { payments: clearing.Payment[]; decimals: number }) {
  if (!payments.length) return <p className="muted">Nothing moves: every position nets to zero.</p>;
  return (
    <ul className="plain">
      {payments.map((p, i) => (
        <li key={i}><span className="mono">{p.from.startsWith("0x") ? short(p.from) : p.from}</span> pays <span className="mono">{p.to.startsWith("0x") ? short(p.to) : p.to}</span> <span className="mono">{fmtAmount(p.amount, decimals)}</span></li>
      ))}
    </ul>
  );
}

/** Steps to register `amount` owed to `creditor`: deposit the shortfall of the FREE balance first, then register. */
export function registerSteps(ledger: clearing.LedgerState, creditor: Address, amount: bigint, freeBalance: bigint | undefined): PreparedTx[] {
  if (!ledger.vaultBound) throw new InputError("The ledger has no settlement vault bound yet: registration is impossible until its deployer calls bindVault.");
  if (amount < ledger.minAmount) throw new InputError(`amount: at least the ledger's minimum (${ledger.minAmount} base units)`);
  if (freeBalance === undefined) throw new InputError("Connect a wallet first: registering locks collateral from your free balance in the vault.");
  const short = amount > freeBalance ? amount - freeBalance : 0n;
  return [...(short > 0n ? clearing.prepareSettlementDeposit(ledger.vault, ledger.token, short) : []), clearing.prepareRegisterObligation(LEDGER, creditor, amount)];
}

const RING = "# debtor, creditor, amount. Any labels; nothing is sent.\nA, B, 100\nB, C, 80\nC, A, 60";

function Scratchpad({ decimals, ledger, engineMax }: { decimals: number; ledger: clearing.LedgerState; engineMax: bigint | null }) {
  const [text, setText] = useState(RING);
  let result: ReturnType<typeof clearing.previewClearing> | undefined;
  let error: string | undefined;
  try {
    const maxP = engineMax !== null && engineMax < ledger.maxParticipants ? engineMax : ledger.maxParticipants;
    result = clearing.previewClearing(parseScratch(text, decimals), { maxParticipants: maxP, maxObligations: ledger.maxObligationsPerEpoch, minAmount: ledger.minAmount });
  } catch (e) {
    error = errorText(e);
  }
  return (
    <Card title="Netting scratchpad (offline)">
      <p className="small muted">The same greedy netting the engine runs on-chain, computed here before anything is registered, with this ledger's limits.</p>
      <textarea aria-label="obligations" rows={6} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
      {error ? <p className="error">{error}</p> : result && (
        <>
          <KV rows={[["Gross", fmtAmount(result.gross, decimals)], ["Moved", fmtAmount(result.moved, decimals)], ["Payments", String(result.payments.length)]]} />
          {refusalText(result) && <p className="error small">{refusalText(result)}</p>}
          <Payments payments={result.payments} decimals={decimals} />
        </>
      )}
    </Card>
  );
}
