import { encodeFunctionData, hashTypedData, recoverTypedDataAddress, type Address, type Hex, type LocalAccount } from "viem";
import { clearaSettlementAdapterAbi } from "./abis.js";
import { CHAINS } from "./chains.js";
import type { Clients } from "./clients.js";
import { WracklineError } from "./errors.js";
import type { PreparedTx } from "./types.js";

/**
 * Cleara "settlement" slice: the SOURCE-CHAIN settlement adapter. A configured authorizationSigner signs an exact
 * EIP-712 authorization. Anyone submits it. Only the named debtor can then execute it. Execution moves the token and
 * emits SettlementExecuted, the event Wrackline watches.
 *
 * SCOPE, STATED PLAINLY: this is the settlement adapter on Ethereum Sepolia only. Cleara's clearing engine, which nets
 * reciprocal obligations, lives on Creditcoin and is NOT part of this SDK or of anything deployed here. Calling this
 * slice "clearing" would overclaim.
 */
/** Cleara authorization statuses, indexed by the on-chain enum value. */
export const AUTH_STATUS = ["NONE", "AUTHORIZED", "CONSUMED", "CANCELLED"] as const;
/** One of {@link AUTH_STATUS}. */
export type AuthStatusName = (typeof AUTH_STATUS)[number];

/** The fields of a Cleara EIP-712 settlement authorization. */
export interface SettlementAuthorization {
  obligationId: Hex;
  settlementId: Hex;
  residualId: Hex;
  debtor: Address;
  creditor: Address;
  assetClassId: Hex;
  token: Address;
  /** In the token's units. Cleara's mock token is 18 decimals. */
  amount: bigint;
  /** Unix seconds. */
  expiresAt: bigint;
}

/** An authorization as `getAuthorization` reads it. A never-authorized obligation reads as `status: "NONE"`. */
export interface AuthorizationState extends SettlementAuthorization {
  exists: boolean;
  status: AuthStatusName;
  canExecute: boolean;
}

const ZERO_HASH: Hex = "0x0000000000000000000000000000000000000000000000000000000000000000";
const ZERO_ADDR: Address = "0x0000000000000000000000000000000000000000";

/** True if `e` is the adapter's `UnknownAuthorization` revert (the obligation was never authorized). */
function isUnknownAuthorization(e: unknown): boolean {
  let cur: unknown = e;
  for (let i = 0; i < 12 && cur && typeof cur === "object"; i++) {
    const n = cur as { name?: unknown; data?: { errorName?: unknown }; cause?: unknown };
    if (n.name === "ContractFunctionRevertedError" && n.data?.errorName === "UnknownAuthorization") return true;
    cur = n.cause;
  }
  return false;
}

/**
 * Read an authorization on the Sepolia settlement adapter. "Never authorized" (the adapter's `UnknownAuthorization`
 * revert) is `status: "NONE"`. Any other failure (RPC error, timeout, a different revert, no contract) throws: it is
 * "could not read", not "does not exist".
 *
 * @throws {@link WracklineError} `READ_FAILED`, with the underlying error as `cause`.
 */
export async function getAuthorization(clients: Clients, adapter: Address, obligationId: Hex): Promise<AuthorizationState> {
  const c = clients.sepolia;
  const none: AuthorizationState = { obligationId, settlementId: ZERO_HASH, residualId: ZERO_HASH, debtor: ZERO_ADDR, creditor: ZERO_ADDR, assetClassId: ZERO_HASH, token: ZERO_ADDR, amount: 0n, expiresAt: 0n, exists: false, status: "NONE", canExecute: false };
  let a: Awaited<ReturnType<typeof readAuth>>;
  try {
    a = await readAuth(clients, adapter, obligationId);
  } catch (e) {
    if (isUnknownAuthorization(e)) return none;
    throw new WracklineError("READ_FAILED", `Could not read authorization ${obligationId} from ${adapter}.`, { cause: e });
  }
  let canExecute: boolean;
  try {
    canExecute = await c.readContract({ address: adapter, abi: clearaSettlementAdapterAbi, functionName: "canExecute", args: [obligationId] });
  } catch (e) {
    throw new WracklineError("READ_FAILED", `Could not read canExecute(${obligationId}) from ${adapter}.`, { cause: e });
  }
  return { obligationId: a.obligationId, settlementId: a.settlementId, residualId: a.residualId, debtor: a.debtor, creditor: a.creditor, assetClassId: a.assetClassId, token: a.token, amount: a.amount, expiresAt: BigInt(a.expiresAt), exists: true, status: AUTH_STATUS[a.status] ?? "NONE", canExecute };
}

const readAuth = (clients: Clients, adapter: Address, obligationId: Hex) =>
  clients.sepolia.readContract({ address: adapter, abi: clearaSettlementAdapterAbi, functionName: "getAuthorization", args: [obligationId] });

/** EIP-712 typed data for an authorization. The domain matches what the adapter reports from `eip712Domain()`. */
export function authorizationTypedData(adapter: Address, a: SettlementAuthorization, chainId = CHAINS.sepolia.chain.id) {
  return {
    domain: { name: "Cleara Settlement Adapter", version: "2", chainId, verifyingContract: adapter },
    types: {
      SettlementAuthorization: [
        { name: "obligationId", type: "bytes32" }, { name: "settlementId", type: "bytes32" }, { name: "residualId", type: "bytes32" },
        { name: "debtor", type: "address" }, { name: "creditor", type: "address" }, { name: "assetClassId", type: "bytes32" },
        { name: "token", type: "address" }, { name: "amount", type: "uint256" }, { name: "expiresAt", type: "uint64" },
      ],
    },
    primaryType: "SettlementAuthorization",
    message: { ...a },
  } as const;
}

/** The digest the adapter will check. Computed locally, and tested to equal the adapter's own `authorizationDigest`. */
export function authorizationDigest(adapter: Address, a: SettlementAuthorization, chainId?: number): Hex {
  return hashTypedData(authorizationTypedData(adapter, a, chainId));
}

/**
 * Sign an authorization with the authorizationSigner's local account. The SDK never creates or stores a key: the
 * caller passes an account it already controls. Returns a signature the adapter's `authorizeSettlement` accepts.
 */
export async function signAuthorization(signer: LocalAccount, adapter: Address, a: SettlementAuthorization, chainId?: number): Promise<Hex> {
  return signer.signTypedData(authorizationTypedData(adapter, a, chainId));
}

/** Recover the address that signed an authorization (compare it with the adapter's authorizationSigner). */
export async function recoverAuthorizationSigner(adapter: Address, a: SettlementAuthorization, signature: Hex, chainId?: number): Promise<Address> {
  return recoverTypedDataAddress({ ...authorizationTypedData(adapter, a, chainId), signature });
}

const tx = (to: Address, data: Hex, description: string, requires: string[]): PreparedTx => ({
  chain: "sepolia", chainId: CHAINS.sepolia.chain.id, to, data, value: 0n, description, requires,
});

/** An unsigned `authorizeSettlement(...)` that records a signed authorization. Anyone may submit it. */
export function prepareAuthorizeSettlement(adapter: Address, a: SettlementAuthorization, signature: Hex): PreparedTx {
  return tx(adapter,
    encodeFunctionData({ abi: clearaSettlementAdapterAbi, functionName: "authorizeSettlement", args: [a.obligationId, a.settlementId, a.residualId, a.debtor, a.creditor, a.assetClassId, a.token, a.amount, a.expiresAt, signature] }),
    `Record on the Cleara adapter ${adapter} the signed authorization for obligation ${a.obligationId}: the debtor ${a.debtor} may pay ${a.amount} base units of ${a.token} to the creditor ${a.creditor} until ${a.expiresAt}. Anyone may submit it.`,
    ["The signature is from the adapter's authorizationSigner over exactly these fields.", "expiresAt is in the future.", "The token is the adapter's supported token.", "The obligation, settlement and residual ids are all unused."]);
}

/** Only the authorization's debtor can send this. It moves `amount` from the debtor to the creditor and emits SettlementExecuted. */
export function prepareExecuteSettlement(adapter: Address, obligationId: Hex): PreparedTx {
  return tx(adapter, encodeFunctionData({ abi: clearaSettlementAdapterAbi, functionName: "executeSettlement", args: [obligationId] }),
    `Execute the settlement for ${obligationId}. This emits the SettlementExecuted event that Wrackline's watch reacts to.`,
    ["The sender is the authorization's debtor.", "The authorization is AUTHORIZED and not expired.", "The debtor approved the adapter for `amount` of the token and holds it."]);
}
