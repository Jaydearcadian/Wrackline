import { useState } from "react";
import { parseEther, type Address } from "viem";
import { prepareDepositToWatch, type ReactiveHealth } from "@wrackline/sdk";
import { fmtAmount, InputError } from "../lib/format";
import { TxRunner } from "./TxRunner";
import { Field, KV, yes } from "./ui";

/** Funding health of a reactive contract on Lasna, and a top-up. The same check and fix applies to every one of them. */
export function ReactiveFunding({ health, role, onDone }: { health: ReactiveHealth; role: string; onDone: () => void }) {
  const [amount, setAmount] = useState("0.5");
  return (
    <div>
      <KV rows={[
        ["Debt (REACT)", health.debt > 0n ? <span className="error">{fmtAmount(health.debt, 18)}. Receives nothing until repaid.</span> : "0"],
        ["Reserves + balance (REACT)", fmtAmount(health.reserves + health.balance, 18)],
        ["Events it can pay for (estimate)", health.estimatedEventsRemaining.toString()],
        ["Deployed", yes(health.hasCode)],
      ]} />
      <Field label={`Top up the ${role} (REACT on Lasna)`} value={amount} onChange={setAmount} hint="Repays any debt first, then credits reserves. Missed events are not replayed." />
      <TxRunner label={`fund the ${role}`} build={() => {
        const v = Number(amount);
        if (!Number.isFinite(v) || v <= 0) throw new InputError("amount: enter a positive REACT amount");
        if (v > 10) throw new InputError("amount: more than 10 REACT is not needed for a testnet demo");
        return [prepareDepositToWatch(health.address as Address, parseEther(amount.trim()))];
      }} onDone={onDone} />
    </div>
  );
}
