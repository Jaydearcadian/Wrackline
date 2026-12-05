import { Icon } from "../../components/art";
import { stepperOf, type FlowStage } from "./flow";

/** Lock → Waiting for the event → Proven → Released (or Reclaimed). The waiting leg is dashed: no delivery acknowledgement. */
export function Stepper({ stage, label = "Release steps" }: { stage: FlowStage; label?: string }) {
  const steps = stepperOf(stage);
  return (
    <ol className="stepper" aria-label={label}>
      {steps.map((s, i) => (
        <li key={s.id} className={`sp sp-${s.state}${s.id === "waiting" ? " sp-dashed" : ""}`} aria-current={s.state === "current" ? "step" : undefined}>
          <span className="sp-dot" aria-hidden="true">{s.state === "done" ? <Icon name="check" size={14} /> : i + 1}</span>
          <span className="sp-label">{s.label}<span className="sr-only">{s.state === "done" ? " (done)" : s.state === "current" ? " (now)" : ""}</span></span>
        </li>
      ))}
    </ol>
  );
}
