import { useMemo, useState } from "react";
import type { Address } from "viem";
import { DEPLOYMENTS, clearing } from "@wrackline/sdk";
import { ReactiveFunding } from "../components/Funding";
import { TxRunner } from "../components/TxRunner";
import { Addr, Badge, Card, Field, Findings, KV, ReadState, yes } from "../components/ui";
import { useApp } from "../lib/context";
import { amountSummary, errorText, fmtAmount, InputError, parseAddress, parseAmount, parseUint, short, withAmount } from "../lib/format";
import { prepareMintTestUsdc } from "../lib/harness";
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

export function NetPage() {
  const { clients, account } = useApp();
  const r = useAsync(async () => {
    const [ledger, diag] = await Promise.all([clearing.getLedgerState(clients, LEDGER), clearing.diagnoseClearing(clients, ENGINE, { ledger: LEDGER, vault: VAULT })]);
    const token = await readToken(clients, ledger.token, account);
    return { ledger, diag, token };
  }, [clients, account]);
  const d = r.data;
  const dec = d?.token.decimals ?? 6;

  return (
    <div>
      <div className="page-head">
        <h2>Net: reactive multilateral clearing</h2>
        <ReadState loading={r.loading} error={r.error} updatedAt={r.updatedAt} onRefresh={r.refresh} />
      </div>
      <p className="lede">
        Debtors register what they owe on Base Sepolia. The clearer closes the epoch. The engine on Reactive Lasna nets every
        obligation and the vault moves only the net. One token, one chain per ledger. A payer short of deposits leaves a recorded
        shortfall, not a revert.
      </p>
      {d ? (
        <div className="grid">
          <Card title="Ledger (Base Sepolia)">
            <KV rows={[
              ["Ledger", <Addr chain="baseSepolia" address={LEDGER} />],
              ["Open epoch", String(d.ledger.currentEpoch)],
              ["Obligations in it", `${d.ledger.currentEpochCount} of max ${d.ledger.maxObligationsPerEpoch}`],
              ["Clearer (may close)", <Addr chain="baseSepolia" address={d.ledger.clearer} />],
              ["You are the clearer", account ? yes(account.toLowerCase() === d.ledger.clearer.toLowerCase()) : "connect a wallet"],
              ["Token", <><Addr chain="baseSepolia" address={d.ledger.token} /> {d.token.symbol}</>],
            ]} />
          </Card>

          <Card title={<>Engine (Lasna) <Badge status={d.diag.severity} /></>}>
            <KV rows={[
              ["Engine", <Addr chain="lasna" address={ENGINE} />],
              ["Settles into", <Addr chain="baseSepolia" address={d.diag.engine.vault} />],
              ["Events seen", String(d.diag.engine.seen)],
              ["Epochs cleared", String(d.diag.engine.epochsCleared)],
            ]} />
            <Findings findings={d.diag.findings} />
          </Card>

          <EpochView currentEpoch={d.ledger.currentEpoch} decimals={dec} symbol={d.token.symbol} />

          <Card title="Register and close">
            <RegisterForm decimals={dec} symbol={d.token.symbol} onDone={r.refresh} />
            <h4>Close the open epoch</h4>
            <p className="small muted">Clearer only. The engine clears once it has seen every obligation the close announces, in any order.</p>
            <TxRunner label={`close epoch ${d.ledger.currentEpoch}`} build={() => [clearing.prepareRequestClearing(LEDGER)]} onDone={r.refresh} />
          </Card>

          <Card title="Settlement vault">
            <VaultForm token={d.ledger.token} decimals={dec} symbol={d.token.symbol} walletBalance={d.token.balance} onDone={r.refresh} />
          </Card>

          <Card title="Engine funding (REACT)"><ReactiveFunding health={d.diag.engine.health} role="clearing engine" onDone={r.refresh} /></Card>

          <Scratchpad decimals={dec} />
        </div>
      ) : (
        <p className="muted">{r.error ? "Could not read the clearing stack. Treat it as unverified." : "Reading…"}</p>
      )}
    </div>
  );
}

function EpochView({ currentEpoch, decimals, symbol }: { currentEpoch: bigint; decimals: number; symbol: string }) {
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
      const settlement = await clearing.getSettlement(clients, VAULT, epoch, accounts, preview.payments.map((p) => ({ from: p.from, to: p.to })));
      setLoaded({ epoch, engine, obs, settlement });
    } catch (e) {
      setError(e instanceof InputError ? e.message : errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const preview = useMemo(() => (loaded ? clearing.previewClearing(loaded.obs.obligations) : undefined), [loaded]);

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
      {loaded && preview && (
        <>
          <KV rows={[
            ["Engine: obligations seen / announced", `${loaded.engine.obligationsSeen} / ${loaded.engine.closeSeen ? loaded.engine.announcedCount : "not closed yet"}`],
            ["Engine: cleared", loaded.engine.cleared ? yes(true, "yes") : loaded.engine.waiting ? <span className="muted">waiting for obligations to arrive</span> : yes(false)],
            ["Vault: settled", yes(loaded.settlement.settled)],
            ["Obligations found in logs", `${loaded.obs.obligations.length} of ${loaded.obs.expected}${loaded.obs.complete ? "" : " (incomplete: widen the look-back or set blocks)"}`],
            ["Gross owed", `${fmtAmount(preview.gross, decimals)} ${symbol}`],
            ["Moved after netting", `${fmtAmount(preview.moved, decimals)} ${symbol}`],
          ]} />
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
          <h4>Net payments {loaded.settlement.settled ? "(settled)" : "(expected)"}</h4>
          <Payments payments={preview.payments} decimals={decimals} />
          {loaded.settlement.balances.length > 0 && (
            <>
              <h4>Vault balances now</h4>
              <ul className="plain">{loaded.settlement.balances.map((b) => <li key={b.account}><Addr chain="baseSepolia" address={b.account} /> <span className="mono">{fmtAmount(b.balance, decimals)}</span></li>)}</ul>
            </>
          )}
          {loaded.settlement.shortfalls.length > 0 && (
            <>
              <h4>Open shortfalls</h4>
              {loaded.settlement.shortfalls.map((s) => (
                <div key={`${s.from}-${s.to}`} className="shortfall">
                  <span><Addr chain="baseSepolia" address={s.from} /> owes <Addr chain="baseSepolia" address={s.to} /> <span className="mono">{fmtAmount(s.amount, decimals)}</span></span>
                  <TxRunner label="cover this shortfall" build={() => [clearing.prepareCoverShortfall(VAULT, loaded.epoch, s.from, s.to, s.amount)]} onDone={() => void load()} />
                </div>
              ))}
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

function RegisterForm({ decimals, symbol, onDone }: { decimals: number; symbol: string; onDone: () => void }) {
  const [creditor, setCreditor] = useState("");
  const [amount, setAmount] = useState("10");
  return (
    <div>
      <p className="small muted">You register what YOU owe. Nobody can register a debt in someone else's name.</p>
      <Field label="Creditor" value={creditor} onChange={setCreditor} placeholder="0x…" />
      <Field label="Amount you owe" value={amount} onChange={setAmount} />
      <TxRunner label="register an obligation" summary={withAmount("You owe", amountSummary(amount, decimals, symbol))} build={() => [clearing.prepareRegisterObligation(LEDGER, parseAddress(creditor, "creditor"), parseAmount(amount, decimals))]} onDone={onDone} />
    </div>
  );
}

function VaultForm({ token, decimals, symbol, walletBalance, onDone }: { token: Address; decimals: number; symbol: string; walletBalance?: bigint; onDone: () => void }) {
  const { clients, account } = useApp();
  const bal = useAsync(() => (account ? clearing.getSettlement(clients, VAULT, 0n, [account]) : Promise.resolve(undefined)), [clients, account]);
  const [mint, setMint] = useState("100");
  const [dep, setDep] = useState("10");
  const [wd, setWd] = useState("1");
  const refresh = () => { bal.refresh(); onDone(); };
  return (
    <div>
      <KV rows={[
        ["Vault", <Addr chain="baseSepolia" address={VAULT} />],
        ["Your vault balance", bal.data?.balances[0] ? `${fmtAmount(bal.data.balances[0].balance, decimals)} ${symbol}` : "connect a wallet"],
        ["Your wallet balance", walletBalance === undefined ? "connect a wallet" : `${fmtAmount(walletBalance, decimals)} ${symbol}`],
      ]} />
      <Field label={`Mint ${symbol} (demo harness)`} value={mint} onChange={setMint} />
      <TxRunner label={`mint ${symbol}`} summary={withAmount("Mint", amountSummary(mint, decimals, symbol))} build={() => { if (!account) throw new InputError("Connect a wallet first."); return [prepareMintTestUsdc(account, parseAmount(mint, decimals))]; }} onDone={refresh} />
      <Field label="Deposit collateral" value={dep} onChange={setDep} hint="Settlement pays from deposited balances. Without enough, a shortfall is recorded." />
      <TxRunner label="deposit (approve, then deposit)" summary={withAmount("Deposit", amountSummary(dep, decimals, symbol))} build={() => clearing.prepareSettlementDeposit(VAULT, token, parseAmount(dep, decimals))} onDone={refresh} />
      <Field label="Withdraw" value={wd} onChange={setWd} />
      <TxRunner label="withdraw" summary={withAmount("Withdraw", amountSummary(wd, decimals, symbol))} build={() => [clearing.prepareSettlementWithdraw(VAULT, parseAmount(wd, decimals))]} onDone={refresh} />
    </div>
  );
}

const RING = "# debtor, creditor, amount. Any labels; nothing is sent.\nA, B, 100\nB, C, 80\nC, A, 60";

function Scratchpad({ decimals }: { decimals: number }) {
  const [text, setText] = useState(RING);
  let result: ReturnType<typeof clearing.previewClearing> | undefined;
  let error: string | undefined;
  try {
    result = clearing.previewClearing(parseScratch(text, decimals));
  } catch (e) {
    error = errorText(e);
  }
  return (
    <Card title="Netting scratchpad (offline)">
      <p className="small muted">The same greedy netting the engine runs on-chain, computed here before anything is registered.</p>
      <textarea aria-label="obligations" rows={6} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
      {error ? <p className="error">{error}</p> : result && (
        <>
          <KV rows={[["Gross", fmtAmount(result.gross, decimals)], ["Moved", fmtAmount(result.moved, decimals)], ["Payments", String(result.payments.length)]]} />
          <Payments payments={result.payments} decimals={decimals} />
        </>
      )}
    </Card>
  );
}
