import type { ReactNode } from "react";
import { Advanced, CodeCard, KV } from "../../components/ui";

/**
 * Extra developer details for an action: ids and other raw values, and the SDK snippet for the same action. Passed to
 * the transaction runner's `details`, which shows them inside its own "Developer details" after each step's SDK
 * description, checks and raw fields.
 */
export function StepExtras({ snippet, rows = [] }: { snippet?: string; rows?: [ReactNode, ReactNode][] }) {
  return (
    <>
      {rows.length > 0 && <KV rows={rows} />}
      {snippet && <CodeCard title="Copy & run: the same action with the SDK" code={snippet} />}
    </>
  );
}

/** The same rows in their own closed "Developer details" drawer, for places without a runner (a commitment's ids). */
export function StepDetails({ rows = [], snippet }: { rows?: [ReactNode, ReactNode][]; snippet?: string }) {
  return <Advanced><StepExtras rows={rows} snippet={snippet} /></Advanced>;
}
