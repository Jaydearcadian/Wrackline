import { useState } from "react";
import type { Hex } from "viem";
import { commitmentIdOf, diagnoseWatch } from "@wrackline/sdk";
import { Advanced, Card, Field, Select } from "../../components/ui";
import { useApp } from "../../lib/context";
import { useGateData } from "../../lib/data";
import { InputError, parseAddress, parseBytes32 } from "../../lib/format";
import { useAsync } from "../../lib/useAsync";
import { PageHead } from "../common";
import { CommitmentCard } from "./CommitmentCard";
import { originFor } from "./Lock";
import { GATE, keyFor, OUTCOMES, outcomeFor, WATCH, type OutcomeKey } from "./shared";

/** Find a commitment by its id (or rebuild the id from origin, key, sponsor and outcome) and show its proof and actions. */
export function FindProofPage() {
  const { clients, account } = useApp();
  const gate = useGateData();
  const diag = useAsync(() => diagnoseWatch(clients, WATCH, GATE), [clients]);
  const origins = diag.data?.watch.origins ?? [];
  const [idText, setIdText] = useState("");
  const [source, setSource] = useState<"settlement" | "saga">("settlement");
  const [party, setParty] = useState("");
  const [key, setKey] = useState("");
  const [sponsor, setSponsor] = useState("");
  const [outcome, setOutcome] = useState<OutcomeKey>("any");
  const [found, setFound] = useState<Hex>();
  const [error, setError] = useState<string>();

  const byId = () => {
    setError(undefined);
    try { setFound(parseBytes32(idText, "commitment id")); } catch (e) { setFound(undefined); setError(e instanceof Error ? e.message : String(e)); }
  };
  const byParts = () => {
    setError(undefined);
    try {
      const o = originFor(origins, source);
      if (!o) throw new InputError("origin: the watch reports no such origin right now");
      const who = parseAddress(sponsor || account || "", "sponsor");
      setFound(commitmentIdOf(o.chainId, o.emitter, keyFor(o, key, parseAddress(party || who, "who settles it")), who, outcomeFor(o, source === "settlement" ? "any" : outcome)));
    } catch (e) {
      setFound(undefined);
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div>
      <PageHead kicker="Release" title="Find a proof" lede="Paste a commitment id to see its state on the gate, the proof that can release it, and what anyone can do next." />
      <Card title="Commitment" className="wide">
        <form className="row wrap end" onSubmit={(e) => { e.preventDefault(); byId(); }}>
          <Field label="Commitment id" value={idText} onChange={setIdText} placeholder="0x… (64 hex characters)" error={error && !key ? error : undefined} />
          <button className="btn btn-primary" type="submit">Look up</button>
        </form>
        <Advanced title="I don't have the id">
          <p className="small muted">The id is built from the origin, the key, the sponsor (the account that committed) and the outcome it waits for.</p>
          <Select label="Origin" value={source} onChange={setSource} options={[{ value: "settlement", label: "Settlement (SettlementDesk, Ethereum Sepolia)" }, { value: "saga", label: "Saga (SagaDesk, Base Sepolia)" }]} />
          <Field label="Label or key" value={key} onChange={setKey} placeholder="run-42, or 0x…" />
          <Field label="Sponsor" value={sponsor} onChange={setSponsor} placeholder={account ?? "0x…"} hint="Ids are bound to the sponsor. Default: your address." />
          <Field label="Who settles it (debtor or agent)" value={party} onChange={setParty} placeholder={sponsor || account || "0x…"} hint="Needed with a label. Default: the sponsor." />
          {source === "saga" && <Select label="Only if…" value={outcome} onChange={setOutcome} options={(Object.keys(OUTCOMES) as OutcomeKey[]).map((k) => ({ value: k, label: OUTCOMES[k].label }))} />}
          <button className="btn" onClick={byParts} disabled={!origins.length}>{origins.length ? "Build the id and look up" : "Reading the watch's origins…"}</button>
          {error && key && <p className="error small" role="alert">{error}</p>}
        </Advanced>
      </Card>
      {found && <CommitmentCard key={found} id={found} indexed={gate.commitments.find((c) => c.id === found.toLowerCase())} />}
    </div>
  );
}
