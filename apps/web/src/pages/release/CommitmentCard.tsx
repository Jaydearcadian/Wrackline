import { useState, type ReactNode } from "react";
import type { Hex } from "viem";
import { abis, CHAIN_BY_ID, findProof, getCommitmentById, getReleasingProof, outcomeLabel, prepareClaim, prepareReclaim, prepareRelease, type ProofSearch } from "@wrackline/sdk";
import { StatusPill } from "../../components/art";
import { TxRunner } from "../../components/TxRunner";
import { Addr, KV, TxLink } from "../../components/ui";
import { useApp } from "../../lib/context";
import { chainLabelOf, errorText, fmtAmount, fmtTime, InputError, short } from "../../lib/format";
import type { IndexedCommitment } from "../../lib/gateLog";
import { useAsync } from "../../lib/useAsync";
import { StepDetails, StepExtras } from "./details";
import { flowOf, type FlowStage } from "./flow";
import { GATE, KIND_LABEL, ProofResult, TOKEN } from "./shared";
import { claimSnippet, reclaimSnippet, releaseSnippet } from "./snippets";
import { Stepper } from "./Stepper";

const STAGE_PILL: Record<FlowStage, { status: "ok" | "pending" | "info" | "unknown"; word: string }> = {
  lock: { status: "unknown", word: "Not on the gate" },
  waiting: { status: "pending", word: "Waiting" },
  proven: { status: "info", word: "Proven" },
  released: { status: "ok", word: "Released" },
  reclaimed: { status: "info", word: "Reclaimed" },
};

/** Read one commitment from the gate (status, the releasing proof, any escrow) and offer the next action. */
export function CommitmentCard({ id, indexed, decimals = 6, symbol = "tUSDC" }: { id: Hex; indexed?: IndexedCommitment; decimals?: number; symbol?: string }) {
  const { clients, account } = useApp();
  const r = useAsync(async (signal) => {
    const c = await getCommitmentById(clients, GATE, id);
    signal.throwIfAborted();
    const [proof, escrowed] = await Promise.all([
      c.status === "Funded" ? getReleasingProof(clients, GATE, id).then((p) => p, () => undefined) : Promise.resolve(null),
      c.status === "Released"
        ? (clients.baseSepolia.readContract({ address: GATE, abi: abis.wracklineGateAbi, functionName: "escrowed", args: [c.beneficiary, c.token] }) as Promise<bigint>).catch(() => undefined)
        : Promise.resolve(0n),
    ]);
    return { c, proof, escrowed };
  }, [clients, id]);
  const [search, setSearch] = useState<ProofSearch>();
  const [searching, setSearching] = useState(false);
  const [searchErr, setSearchErr] = useState<string>();

  const c = r.data?.c;
  const flow = c ? flowOf({ status: c.status, releasingProof: r.data!.proof, reclaimable: c.reclaimable, sponsor: c.sponsor, beneficiary: c.beneficiary, me: account, escrowed: r.data!.escrowed }) : undefined;
  const role = c && account ? [c.sponsor.toLowerCase() === account.toLowerCase() ? "you sponsor it" : "", c.beneficiary.toLowerCase() === account.toLowerCase() ? "you receive it" : ""].filter(Boolean).join(", ") : "";
  const originChain = indexed ? chainLabelOf(indexed.originChainId) ?? CHAIN_BY_ID[Number(indexed.originChainId)]?.chain.name : undefined;
  const pill = flow ? STAGE_PILL[flow.stage] : undefined;

  const look = async () => {
    if (!c) return;
    setSearchErr(undefined);
    setSearching(true);
    try { setSearch(await findProof(clients, GATE, c, { lookbackSeconds: 6 * 3600 })); } catch (e) { setSearchErr(errorText(e)); } finally { setSearching(false); }
  };

  return (
    <article className="card commitment" aria-label={`Commitment ${short(id)}`}>
      <header className="card-head">
        <h2>
          {c ? `${fmtAmount(c.amount, decimals)} ${symbol}` : `Commitment ${short(id)}`}
          {indexed && <span className="muted small"> · {indexed.originChainId === 11155111n ? KIND_LABEL[1] : "Talos saga"}{originChain ? ` on ${originChain}` : ""}</span>}
        </h2>
        {pill ? <StatusPill status={pill.status}>{pill.word}</StatusPill> : r.error ? <StatusPill status="unknown" /> : null}
      </header>
      {r.error && !c && <p className="error small">Couldn't read this commitment: {r.error.slice(0, 160)}. We won't guess its state.</p>}
      {!c && !r.error && <p className="muted small">Reading the gate…</p>}
      {c && flow && (
        <>
          <Stepper stage={flow.stage} label={`Steps for commitment ${short(id)}`} />
          <p className="flow-note">{flow.note}</p>
          <KV rows={[
            ["Beneficiary", <Addr chain="baseSepolia" address={c.beneficiary} />],
            ["Sponsor", <Addr chain="baseSepolia" address={c.sponsor} />],
            ...(role ? [["You", role] as [string, string]] : []),
            ["Released by", outcomeLabel(c.requiredTopic0)],
            ["Reclaim from", `${fmtTime(c.reclaimAfter)}${c.reclaimable ? " (passed)" : ""}`],
            ...(indexed?.releasedTx ? [["Receipt", <TxLink chain="baseSepolia" hash={indexed.releasedTx} />] as [string, ReactNode]] : []),
            ...(indexed?.reclaimedTx ? [["Reclaimed in", <TxLink chain="baseSepolia" hash={indexed.reclaimedTx} />] as [string, ReactNode]] : []),
          ]} />

          {flow.actions.includes("release") && r.data!.proof && (
            <TxRunner label="release the payout" plain={{ commitment: { amount: c.amount, token: c.token, beneficiary: c.beneficiary } }}
              build={() => [prepareRelease(GATE, c.commitmentId, r.data!.proof!)]} onDone={r.refresh}
              details={() => <StepExtras snippet={releaseSnippet(GATE, c.commitmentId, r.data!.proof!, account)} rows={[["Proof (event id)", <span className="mono small break">{r.data!.proof}</span>]]} />} />
          )}
          {flow.actions.includes("reclaim") && (
            <>
              <p className="small muted">Reclaim is the sponsor's, from the reclaim time, and only while no proof that would release it is on the gate. If one lands first, the gate refuses with ReleasableByProof and the payout belongs to the beneficiary.</p>
              <TxRunner label="reclaim the payout" plain={{ commitment: { amount: c.amount, token: c.token, beneficiary: c.beneficiary, reclaimAfter: c.reclaimAfter } }} build={() => {
                if (account && account.toLowerCase() !== c.sponsor.toLowerCase()) throw new InputError("Only the sponsor can reclaim. Connect the sponsor's wallet.");
                return [prepareReclaim(GATE, c.commitmentId)];
              }} onDone={r.refresh} details={() => <StepExtras snippet={reclaimSnippet(GATE, c.commitmentId, c.sponsor)} />} />
            </>
          )}
          {flow.actions.includes("claim") && (
            <TxRunner label="claim the escrowed payout" plain={{ amount: r.data!.escrowed ?? undefined }}
              build={() => [prepareClaim(GATE, c.token ?? TOKEN)]} onDone={r.refresh}
              details={() => <StepExtras snippet={claimSnippet(GATE, c.token, c.beneficiary)} />} />
          )}
          {flow.stage === "waiting" && (
            <div className="row">
              <button className="btn btn-sm" onClick={() => void look()} disabled={searching}>{searching ? "Searching Proven events…" : "Search the logs for a proof"}</button>
              <button className="btn btn-sm" onClick={r.refresh} disabled={r.loading}>Check again</button>
            </div>
          )}
          {searchErr && <p className="error small">{searchErr}</p>}
          {search && <ProofResult gate={GATE} commitment={c} search={search} onDone={r.refresh} />}

          <StepDetails rows={[
            ["Commitment id", <span className="mono small break">{c.commitmentId}</span>],
            ["Key id", <span className="mono small break">{c.keyId}</span>],
            ["requiredTopic0", <span className="mono small break">{c.requiredTopic0}</span>],
            ["Committed at sequence", String(c.createdSeq)],
            ...(indexed ? [["Origin", <span className="mono small break">{indexed.originContract} (chain {String(indexed.originChainId)}), key {indexed.key}</span>] as [string, ReactNode], ["Commit tx", <TxLink chain="baseSepolia" hash={indexed.tx} />] as [string, ReactNode]] : []),
            ...(r.data!.proof ? [["Releasing proof", <span className="mono small break">{r.data!.proof}</span>] as [string, ReactNode]] : []),
          ]} />
        </>
      )}
    </article>
  );
}
