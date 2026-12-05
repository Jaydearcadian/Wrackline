import type { Address } from "viem";
import type { Clients } from "./clients.js";
import { resolveDeployment, type DeploymentOptions } from "./config.js";
import { OBSERVED_REACT_COST_PER_EVENT_WEI } from "./limits.js";
import type { Finding } from "./types.js";
import { systemContractAbi } from "./wrackline.js";

/**
 * Funding health for ANY reactive contract on Lasna: a Wrackline watch, a breaker watch, a detector, or a clearing engine.
 *
 * They all share one failure mode, observed live (docs/EVIDENCE.md Run E): a reactive contract that owes the system
 * contract stops receiving events with no error anywhere. For a breaker that means a trip that never freezes. For a
 * detector it means going blind. For a clearing engine it means an epoch that never clears. This is the one check that
 * catches all of them.
 */
export interface ReactiveHealth {
  address: Address;
  hasCode: boolean;
  /** REACT held by the contract itself. */
  balance: bigint;
  /** REACT credited at the system contract. This pays for `react()` after a deposit. */
  reserves: bigint;
  /** REACT owed to the system contract. Non-zero means NO further events are delivered. */
  debt: bigint;
  /** Rough count of further events it can pay for, from live measurements (~0.02 REACT each). An estimate. */
  estimatedEventsRemaining: bigint;
}

/** Read any reactive contract's REACT balance, reserves and debt at the Lasna system contract. */
export async function getReactiveHealth(clients: Clients, address: Address, opts?: DeploymentOptions): Promise<ReactiveHealth> {
  const l = clients.lasna;
  const code = await l.getCode({ address });
  const hasCode = !!code && code !== "0x";
  if (!hasCode) return { address, hasCode, balance: 0n, reserves: 0n, debt: 0n, estimatedEventsRemaining: 0n };
  const sys = resolveDeployment(opts).infrastructure.system;
  const [balance, reserves, debt] = await Promise.all([
    l.getBalance({ address }),
    l.readContract({ address: sys, abi: systemContractAbi, functionName: "reserves", args: [address] }),
    l.readContract({ address: sys, abi: systemContractAbi, functionName: "debt", args: [address] }),
  ]);
  const estimatedEventsRemaining = debt > 0n ? 0n : (balance + reserves) / OBSERVED_REACT_COST_PER_EVENT_WEI;
  return { address, hasCode, balance, reserves, debt, estimatedEventsRemaining };
}

/**
 * Turn funding health into findings. `role` names what goes silent, so the message says what the failure means for
 * this particular contract ("a trip that never freezes", "an epoch that never clears").
 */
export function fundingFindings(h: ReactiveHealth, role: string, silentMeaning: string): Finding[] {
  if (!h.hasCode) return [{ severity: "critical", code: "no-code", message: `No contract at ${h.address} on Reactive Lasna for the ${role}.` }];
  if (h.debt > 0n) {
    return [{
      severity: "critical",
      code: "reactive-in-debt",
      message: `The ${role} owes ${h.debt} wei of REACT. It receives NO further events, with no error: ${silentMeaning}. Missed events are not replayed.`,
      fix: "depositTo(address) on the system contract (prepareDepositToWatch works for any reactive contract).",
    }];
  }
  if (h.balance + h.reserves === 0n) {
    return [{
      severity: "critical",
      code: "reactive-unfunded",
      message: `The ${role} holds no REACT. It may still receive one event, which puts it in debt; after that ${silentMeaning}.`,
      fix: "Fund it before it is needed (prepareDepositToWatch).",
    }];
  }
  if (h.estimatedEventsRemaining < 5n) {
    return [{ severity: "warning", code: "reactive-low-funds", message: `The ${role} can pay for roughly ${h.estimatedEventsRemaining} more event(s).`, fix: "Top it up with depositTo." }];
  }
  return [{ severity: "ok", code: "reactive-funded", message: `The ${role} has zero debt and can pay for roughly ${h.estimatedEventsRemaining} more events.` }];
}
