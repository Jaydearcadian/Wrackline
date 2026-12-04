/**
 * A stubbed end-to-end run for verifyRun tests: origin tx, the watch's reactive tx, the CALLBACK tx (gate emits Proven)
 * and the RELEASE tx (gate emits Wracklined). Each piece can be broken one at a time.
 */
import { encodeAbiParameters, encodeEventTopics, getAddress, keccak256, pad, toHex, type Address, type Hex } from "viem";
import {
  CALLBACK_REQUEST_TOPIC, DELIVER_CALLBACK_SELECTOR, DEPLOYMENTS, PROVEN_EVENT, TOPICS, WRACKLINED_EVENT, commitmentIdOf, eventIdOf, keyIdOf,
  type Clients,
} from "../../src/index.js";

const D = DEPLOYMENTS;
const lc = (a: string) => a.toLowerCase();
export const addr = (n: number) => getAddress(`0x${n.toString(16).padStart(40, "0")}`);

export interface RunFixture {
  /** Origin logs in the origin tx. Default: one log from the live Cleara adapter at index 4. */
  originLogs?: { address: Address; logIndex: number }[];
  /** Which origin log the callback proved. Default 0. */
  matchIndex?: number;
  /** The emitter the watch is configured with. Default: the live Cleara adapter. */
  configured?: Address;
  /** Topics of the system contract's log in the reactive tx. Default: a callback request from the watch to the gate. */
  systemTopics?: Hex[];
  /** Omit the release tx from the args. */
  noRelease?: boolean;
  /** The release tx's Wracklined names this event id instead of the proven one. */
  releaseEventId?: Hex;
  /** The released commitment's recorded sponsor differs from the one its id was derived with. */
  wrongSponsor?: boolean;
  /** The callback tx carries no Proven log. */
  noProven?: boolean;
  /** Release block (default 21; the callback is in block 20). */
  releaseBlock?: bigint;
}

export function runFixture(o: RunFixture = {}) {
  const originTx = keccak256(toHex("origin")), reactiveTx = keccak256(toHex("reactive")), destTx = keccak256(toHex("dest")), releaseTx = keccak256(toHex("release"));
  const W = D.live.lasna.watch, G = D.live.baseSepolia.gate, token = D.live.baseSepolia.talosTestUsdc, ben = addr(0xbe), sponsor = addr(0x5905);
  const originLogs = o.originLogs ?? [{ address: D.live.sepolia.clearaSettlementAdapter, logIndex: 4 }];
  const m = originLogs[o.matchIndex ?? 0]!;
  const key = keccak256(toHex("k"));
  const eventId = eventIdOf(11155111, m.address, originTx, m.logIndex);
  const keyId = keyIdOf(11155111, m.address, key);
  const commitmentId = commitmentIdOf(11155111, m.address, key, sponsor, 0n);
  const configured = o.configured ?? D.live.sepolia.clearaSettlementAdapter;
  const releaseBlock = o.releaseBlock ?? 21n;

  const provenTopics = encodeEventTopics({ abi: [PROVEN_EVENT], eventName: "Proven", args: { eventId, keyId, topic0: BigInt(TOPICS.clearaSettlementExecuted) } });
  const provenData = encodeAbiParameters([{ type: "uint256" }, { type: "bytes32" }], [9n, originTx]);
  const recTopics = encodeEventTopics({ abi: [WRACKLINED_EVENT], eventName: "Wracklined", args: { commitmentId, eventId: o.releaseEventId ?? eventId, beneficiary: ben } });
  const recData = encodeAbiParameters([{ type: "address" }, { type: "uint128" }, { type: "uint256" }, { type: "bytes32" }, { type: "bool" }], [token, 7n, 9n, originTx, true]);
  const sys = o.systemTopics ?? [CALLBACK_REQUEST_TOPIC, pad(toHex(84532)), pad(lc(W) as Hex), pad(lc(G) as Hex)];

  const clients = {
    sepolia: {
      getTransactionReceipt: async () => ({ status: "success", blockNumber: 10n, logs: originLogs.map((l) => ({ ...l, topics: [TOPICS.clearaSettlementExecuted, key], data: "0x" })) }),
    },
    lasna: {
      getTransactionReceipt: async () => ({ status: "success", logs: [{ address: W, topics: ["0x01"] }, { address: D.infrastructure.system, topics: sys }] }),
      call: async () => ({ data: "0x" }), getCode: async () => "0x6080", getBalance: async () => 0n,
      readContract: async ({ address, functionName }: { address: Address; functionName: string }) => {
        if (lc(address) === lc(D.infrastructure.system)) return 0n;
        switch (functionName) {
          case "active": return true;
          case "gate": return G;
          case "originCount": return 1n;
          case "originAt": return { chainId: 11155111n, emitter: configured, topic0: BigInt(TOPICS.clearaSettlementExecuted), kind: 0, minOriginAmount: 0n };
          default: return 0n;
        }
      },
    },
    baseSepolia: {
      getTransactionReceipt: async ({ hash }: { hash: Hex }) => {
        if (hash === destTx) return { status: "success", blockNumber: 20n, logs: o.noProven ? [] : [{ address: G, topics: provenTopics, data: provenData }] };
        if (hash === releaseTx) return { status: "success", blockNumber: releaseBlock, logs: [{ address: G, topics: recTopics, data: recData }] };
        throw Object.assign(new Error("not found"), { name: "TransactionReceiptNotFoundError" });
      },
      getTransaction: async () => ({ to: D.infrastructure.callbackProxy.baseSepolia, input: DELIVER_CALLBACK_SELECTOR + "00", from: addr(0xf), gas: 1n }),
      readContract: async ({ functionName, blockNumber }: { functionName: string; blockNumber?: bigint }) => {
        if (functionName === "balanceOf") return blockNumber === releaseBlock ? 107n : 100n;
        if (functionName === "_CALLBACK_SENDER") return W;
        if (functionName === "commitmentOf") return { sponsor: o.wrongSponsor ? addr(0xbad) : sponsor, requiredTopic0: 0n, keyId };
        throw new Error(functionName);
      },
    },
  } as unknown as Clients;
  return {
    clients, eventId, keyId, commitmentId,
    args: { originTx, originChain: "sepolia" as const, reactiveTx, destTx, ...(o.noRelease ? {} : { releaseTx }), gate: G, watch: W },
  };
}
