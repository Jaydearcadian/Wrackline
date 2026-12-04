import { AsyncLocalStorage } from "node:async_hooks";
import {
  DEPLOYMENTS, WracklineError, checkPreparedTarget, createClients, rulesFor,
  type ClientOptions, type Clients, type CompiledRule, type Deployment, type KnownTarget, type PreparedTx, type TargetCheck,
} from "@wrackline/sdk";

/**
 * Per-call context shared by the MCP server and the HTTP API: which deployment the tool defaults come from, the
 * per-call cancellation signal, and how `prepare_*` tools treat a target that is not a known deployment.
 */
export interface ToolContext {
  /** Defaults for every optional address argument, and the allowlist targets are checked against. */
  deployments: Deployment;
  /** The relay rules of `deployments`, compiled once. */
  rules: CompiledRule[];
  /** "warn" (default): label the transaction and put a warning first in its description. "refuse": throw instead. */
  targetPolicy: TargetPolicy;
  /** Contracts the operator vouches for in addition to the deployment. */
  extraTargets: readonly KnownTarget[];
  /** Fires when the caller disconnects or the call's deadline passes. */
  signal?: AbortSignal;
}

/** How `prepare_*` tools treat a target or spender that is not in the deployment. */
export type TargetPolicy = "warn" | "refuse";

/** Options that build a {@link ToolContext}. */
export interface ToolContextOptions {
  /** Your own deployment. Default: the recorded testnet stack. */
  deployments?: Deployment;
  /** Default "warn". */
  targetPolicy?: TargetPolicy;
  /** Extra known contracts for the target check. */
  extraTargets?: readonly KnownTarget[];
}

/** Build the static part of a tool context. Compiles the relay rules once. */
export function makeToolContext(opts: ToolContextOptions = {}): ToolContext {
  const deployments = opts.deployments ?? DEPLOYMENTS;
  return { deployments, rules: rulesFor({ deployments }), targetPolicy: opts.targetPolicy ?? "warn", extraTargets: opts.extraTargets ?? [] };
}

/** An error in the caller's input, raised by a tool ("Provide ..."). Its message is tool-authored and safe to return. */
export class ToolInputError extends Error {
  /** @param message - Tool-authored text, safe to show. */
  constructor(message: string) {
    super(message);
    this.name = "ToolInputError";
  }
}

/** A prepared transaction with its target check, as every `prepare_*` tool returns it. */
export type CheckedPreparedTx = PreparedTx & { target: Omit<TargetCheck, "warnings"> & { warnings: string[] } };

/**
 * Check a prepared transaction's target and spender against the context's deployment. Under "warn", unknown targets get
 * a warning FIRST in the description and `target.known: false`. Under "refuse", they throw a {@link ToolInputError}.
 */
export function checkTarget(ctx: ToolContext, tx: PreparedTx): CheckedPreparedTx {
  const t = checkPreparedTarget(tx, { rules: ctx.rules, extraKnown: ctx.extraTargets });
  if (t.warnings.length && ctx.targetPolicy === "refuse") {
    throw new ToolInputError(`${t.warnings.join(" ")} This server only prepares transactions for known deployments (target policy "refuse").`);
  }
  return { ...tx, description: t.warnings.length ? `${t.warnings.join(" ")} ${tx.description}` : tx.description, target: t };
}

/** {@link checkTarget} over one transaction or a list. */
export function checkTargets<T extends PreparedTx | PreparedTx[]>(ctx: ToolContext, txs: T): T extends PreparedTx[] ? CheckedPreparedTx[] : CheckedPreparedTx {
  return (Array.isArray(txs) ? txs.map((t) => checkTarget(ctx, t)) : checkTarget(ctx, txs)) as never;
}

/** A required default the deployment lacks: the caller must pass it. */
export function need<T>(v: T | undefined, what: string): T {
  if (v === undefined || v === null) throw new ToolInputError(`This server's deployment has no default ${what}. Pass it explicitly.`);
  return v;
}

// ---------------------------------------------------------------------------------------------------------------
// Request scope: one deadline and one RPC counter per tool call, carried through async calls into the RPC transport.
// ---------------------------------------------------------------------------------------------------------------

/** What is tracked for the call currently running. */
export interface CallScope {
  signal: AbortSignal;
  /** JSON-RPC requests made so far by this call. */
  rpcCalls: number;
}

const scope = new AsyncLocalStorage<CallScope>();

/** The scope of the call running now, if any. */
export function currentScope(): CallScope | undefined {
  return scope.getStore();
}

/**
 * Clients whose every RPC request honours the CURRENT call's signal (deadline or disconnect) and is counted in its scope.
 * One set of clients serves every call; outside a call they behave like plain clients.
 */
export function createScopedClients(opts: ClientOptions = {}): Clients {
  return createClients({
    ...opts,
    signal: () => scope.getStore()?.signal,
    onRequest: (info) => {
      const s = scope.getStore();
      if (s) s.rpcCalls++;
      opts.onRequest?.(info);
    },
  });
}

/**
 * Run `fn` with a deadline. When `deadlineMs` passes, or `parent` fires, every RPC request of this call fails at once
 * (`DEADLINE_EXCEEDED` / `ABORTED`) and the returned promise rejects, even if `fn` is not listening.
 */
export async function runWithDeadline<T>(deadlineMs: number, parent: AbortSignal | undefined, fn: (signal: AbortSignal) => Promise<T>): Promise<{ value: T; scope: CallScope }> {
  const ctl = new AbortController();
  const onParent = () => ctl.abort(new WracklineError("ABORTED", "The caller went away."));
  if (parent?.aborted) onParent();
  else parent?.addEventListener("abort", onParent, { once: true });
  const timer = setTimeout(() => ctl.abort(new WracklineError("DEADLINE_EXCEEDED", `The request took longer than ${Math.round(deadlineMs / 1000)} s and was stopped.`)), deadlineMs);
  const s: CallScope = { signal: ctl.signal, rpcCalls: 0 };
  try {
    const value = await scope.run(s, () =>
      new Promise<T>((resolve, reject) => {
        const onAbort = () => reject(ctl.signal.reason);
        if (ctl.signal.aborted) return onAbort();
        ctl.signal.addEventListener("abort", onAbort, { once: true });
        fn(ctl.signal).then(resolve, reject).finally(() => ctl.signal.removeEventListener("abort", onAbort));
      }),
    );
    return { value, scope: s };
  } catch (e) {
    throw Object.assign(e instanceof Error ? e : new Error(String(e)), { rpcCalls: s.rpcCalls });
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener("abort", onParent);
    // Anything still running for this call fails at its next RPC request.
    if (!ctl.signal.aborted) ctl.abort(new WracklineError("ABORTED", "The request finished."));
  }
}
