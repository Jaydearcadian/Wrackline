import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Address } from "viem";
import { useApp } from "./context";
import { commitmentsOf, isMine, readGateIndex, type GateIndex, type IndexedCommitment, type IndexProgress } from "./gateLog";
import { errorText } from "./format";

const REFRESH_MS = 60_000;
const START_DELAY_MS = 2_500;

export interface GateData {
  index?: GateIndex;
  commitments: IndexedCommitment[];
  mine: (me?: Address) => IndexedCommitment[];
  loading: boolean;
  progress?: IndexProgress;
  error?: string;
  refresh: () => void;
}

const Ctx = createContext<GateData | null>(null);

/**
 * One gate log index for the whole app (the overview chart and states, the sidebar count, My commitments, Get started),
 * so the log walk runs once. Re-read every minute while the tab is visible: only new blocks are walked.
 */
export function GateDataProvider({ children, enabled = true }: { children: ReactNode; enabled?: boolean }) {
  const { clients } = useApp();
  const [index, setIndex] = useState<GateIndex>();
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<IndexProgress>();
  const [error, setError] = useState<string>();
  const run = useRef<AbortController | undefined>(undefined);
  const latest = useRef<GateIndex | undefined>(undefined);

  const refresh = useCallback(() => {
    if (!enabled) return;
    run.current?.abort();
    const ctrl = new AbortController();
    run.current = ctrl;
    setLoading(true);
    readGateIndex(clients, { prev: latest.current, signal: ctrl.signal, onProgress: (p) => { if (!ctrl.signal.aborted) setProgress(p); } })
      .then((idx) => {
        if (ctrl.signal.aborted) return;
        latest.current = idx;
        setIndex(idx);
        setError(undefined);
      }, (e) => { if (!ctrl.signal.aborted) setError(errorText(e)); })
      .finally(() => { if (!ctrl.signal.aborted) setLoading(false); });
  }, [clients, enabled]);

  useEffect(() => {
    latest.current = undefined;
    setIndex(undefined);
    if (!enabled) return;
    // Start after the page's first reads (the board, balances): they matter more than the history.
    const first = setTimeout(refresh, START_DELAY_MS);
    const t = setInterval(() => { if (typeof document === "undefined" || !document.hidden) refresh(); }, REFRESH_MS);
    return () => { clearTimeout(first); clearInterval(t); run.current?.abort(); };
  }, [refresh, enabled]);

  const commitments = useMemo(() => (index ? commitmentsOf(index) : []), [index]);
  const mine = useCallback((me?: Address) => commitments.filter((c) => isMine(c, me)), [commitments]);
  const value = useMemo<GateData>(() => ({ index, commitments, mine, loading, progress, error, refresh }), [index, commitments, mine, loading, progress, error, refresh]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const EMPTY: GateData = { commitments: [], mine: () => [], loading: false, refresh: () => undefined };

/** The shared gate index. Outside a provider (isolated page tests) it reports nothing rather than throwing. */
export function useGateData(): GateData {
  return useContext(Ctx) ?? EMPTY;
}
