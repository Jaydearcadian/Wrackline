import { useState } from "react";
import { parseEther, type Address } from "viem";
import { prepareDepositToWatch, type ReactiveHealth } from "@wrackline/sdk";
import { fmtAmount, parseNativeAmount } from "../lib/format";
import { TxRunner } from "./TxRunner";
import { Field, KV, yes } from "./ui";

/** Upper bound for one REACT top-up from the app. */
export const MAX_REACT_TOP_UP = parseEther("10");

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
      <TxRunner label={`fund the ${role}`} build={() => [prepareDepositToWatch(health.address as Address, parseNativeAmount(amount, "REACT", MAX_REACT_TOP_UP))]} onDone={onDone} />
    </div>
  );
}
