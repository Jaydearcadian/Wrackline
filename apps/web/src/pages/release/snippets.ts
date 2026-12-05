import type { Address, Hex } from "viem";
import type { CommitParams } from "@wrackline/sdk";

/**
 * "Copy & run" snippets: the same action through the SDK, with the values from the form. They prepare and simulate;
 * signing is left to the reader's own wallet, as in the docs.
 */
const big = (v: bigint | number) => `${v}n`;
const str = (v: string) => JSON.stringify(v);

const TAIL = (from: string) => `for (const tx of steps) {
  const sim = await simulateTransaction(clients, { chain: tx.chain, from: ${str(from)}, to: tx.to, data: tx.data, value: tx.value });
  if (!sim.ok) throw new Error(sim.revert?.message ?? sim.reasons.join("; "));
  // Sign and send with your own wallet. Never spread tx itself: its chain is a key, not a viem Chain.
  await walletClient.sendTransaction({ account: ${str(from)}, ...toTransactionRequest(tx) });
}`;

export function commitSnippet(gate: Address, p: CommitParams): string {
  return `import { createClients, prepareCommit, commitmentIdForParams, simulateTransaction, toTransactionRequest } from "@wrackline/sdk";

const clients = createClients();
const params = {
  originChainId: ${big(p.originChainId)},
  originContract: ${str(p.originContract)},
  key: ${str(p.key)},
  sponsor: ${str(p.sponsor)},
  beneficiary: ${str(p.beneficiary)},
  token: ${str(p.token)},
  amount: ${big(p.amount)},
  minOriginAmount: ${big(p.minOriginAmount ?? 0n)},
  reclaimAfter: ${big(p.reclaimAfter)},
  requiredTopic0: ${typeof p.requiredTopic0 === "string" ? str(p.requiredTopic0) : big(p.requiredTopic0 ?? 0n)},
};
console.log(commitmentIdForParams(params));   // the sponsor-bound id
const steps = prepareCommit(${str(gate)}, params);   // [approve, commit]
${TAIL(p.sponsor)}
`;
}

export function releaseSnippet(gate: Address, commitmentId: Hex, eventId: Hex, from = "0xYourAddress"): string {
  return `import { createClients, getReleasingProof, prepareRelease, simulateTransaction, toTransactionRequest } from "@wrackline/sdk";

const clients = createClients();
const proof = await getReleasingProof(clients, ${str(gate)}, ${str(commitmentId)});
// expected: ${eventId}
const steps = [prepareRelease(${str(gate)}, ${str(commitmentId)}, proof ?? ${str(eventId)})];   // anyone may send it
${TAIL(from)}
`;
}

export function reclaimSnippet(gate: Address, commitmentId: Hex, sponsor: Address): string {
  return `import { createClients, prepareReclaim, simulateTransaction, toTransactionRequest } from "@wrackline/sdk";

const clients = createClients();
const steps = [prepareReclaim(${str(gate)}, ${str(commitmentId)})];   // sponsor only, after reclaimAfter, no releasing proof
${TAIL(sponsor)}
`;
}

export function claimSnippet(gate: Address, token: Address, beneficiary: Address): string {
  return `import { createClients, prepareClaim, simulateTransaction, toTransactionRequest } from "@wrackline/sdk";

const clients = createClients();
const steps = [prepareClaim(${str(gate)}, ${str(token)})];   // pays out what the gate escrowed for you
${TAIL(beneficiary)}
`;
}
