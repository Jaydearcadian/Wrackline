import type { Address, Hex } from "viem";
import type { CommitmentStatus } from "@wrackline/sdk";

/**
 * The release flow as a state machine over chain reads: Lock → Waiting for the event → Proven → Released, or Reclaimed.
 * A stage advances only on an observed fact (the gate's commitment status and `releasingProofOf`), never on a timer.
 */
export type FlowStage = "lock" | "waiting" | "proven" | "released" | "reclaimed";
export type FlowAction = "release" | "reclaim" | "claim";

export interface FlowInput {
  status: CommitmentStatus;
  /** The gate's `releasingProofOf(id)`: a proof id, `null` for none, `undefined` when the read failed. */
  releasingProof: Hex | null | undefined;
  /** The chain's clock has passed `reclaimAfter` (the SDK's `Commitment.reclaimable`). */
  reclaimable: boolean;
  sponsor?: Address;
  beneficiary?: Address;
  me?: Address;
  /** What the gate escrowed for the beneficiary in the payout token, when known. */
  escrowed?: bigint;
}

export interface Flow {
  stage: FlowStage;
  /** What the viewer can do next. Release is anyone's; reclaim is the sponsor's; claim is the beneficiary's. */
  actions: FlowAction[];
  /** One plain sentence: what is true now and what happens next. */
  note: string;
}

const same = (a?: Address, b?: Address) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

export function flowOf(i: FlowInput): Flow {
  const isSponsor = same(i.me, i.sponsor);
  const isBeneficiary = same(i.me, i.beneficiary);
  switch (i.status) {
    case "None":
      return { stage: "lock", actions: [], note: "Not on the gate. Lock a payout first, before the origin event happens." };
    case "Reclaimed":
      return { stage: "reclaimed", actions: [], note: "Reclaimed: the sponsor took the payout back after the timelock. Nothing more to do." };
    case "Released": {
      const owed = (i.escrowed ?? 0n) > 0n;
      return owed && isBeneficiary
        ? { stage: "released", actions: ["claim"], note: "Released, but the transfer couldn't be made directly, so the gate holds it for you. Claim it." }
        : { stage: "released", actions: [], note: owed ? "Released. The gate holds the payout for the beneficiary to claim." : "Released. The receipt is on Base Sepolia." };
    }
    case "Funded": {
      if (i.releasingProof) {
        return {
          stage: "proven", actions: ["release"],
          note: "The event was proven on the gate. Anyone may now release the payout to the beneficiary; the sponsor can no longer reclaim it (ReleasableByProof).",
        };
      }
      const reclaim = isSponsor && i.reclaimable;
      if (i.releasingProof === undefined) {
        return {
          stage: "waiting", actions: reclaim ? ["reclaim"] : [],
          note: "Couldn't check the gate for a proof. We won't say none has landed. Refresh to read again.",
        };
      }
      return {
        stage: "waiting", actions: reclaim ? ["reclaim"] : [],
        note: reclaim
          ? "No proof has landed and the reclaim time has passed. You can take the payout back, or keep waiting for the event."
          : "Waiting for the origin event. Reactive Network doesn't confirm delivery, so we keep checking the gate.",
      };
    }
  }
}

export const STAGES: { id: Exclude<FlowStage, "reclaimed">; label: string }[] = [
  { id: "lock", label: "Lock" },
  { id: "waiting", label: "Waiting for the event" },
  { id: "proven", label: "Proven" },
  { id: "released", label: "Released" },
];

/** Each stage's place for the stepper: done, current or still to come. Reclaimed replaces the last two stages. */
export function stepperOf(stage: FlowStage): { id: string; label: string; state: "done" | "current" | "todo" }[] {
  if (stage === "reclaimed") {
    return [
      { id: "lock", label: "Lock", state: "done" },
      { id: "waiting", label: "Waiting for the event", state: "done" },
      { id: "reclaimed", label: "Reclaimed", state: "current" },
    ];
  }
  const at = STAGES.findIndex((s) => s.id === stage);
  return STAGES.map((s, i) => ({ ...s, state: i < at ? "done" : i === at ? (stage === "released" ? "done" : "current") : "todo" }));
}
