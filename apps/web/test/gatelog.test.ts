/**
 * The gate's event index: 200-block windows from the deploy block, failed windows reported (never skipped silently),
 * the cache stops before the first gap, and the derived commitment states and hourly series. A fake Base Sepolia
 * client; no network.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { encodeAbiParameters, keccak256, toHex, type Address, type Hex } from "viem";
import { DEPLOYMENTS, TOPICS, keyIdOf, type Clients } from "@wrackline/sdk";
import { GATE_DEPLOYED_AT_BLOCK } from "../src/config";
import { commitmentsOf, hourlySeries, readGateIndex, stateCounts } from "../src/lib/gateLog";

const GATE = DEPLOYMENTS.live.baseSepolia.gate;
const ME = "0x1d771Ec828755949f4D3701647667F1F17051239" as Address;
const BOB = "0x000000000000000000000000000000000000B0b0" as Address;
const pad = (a: string) => `0x${a.slice(2).toLowerCase().padStart(64, "0")}` as Hex;
const ORIGIN = DEPLOYMENTS.live.sepolia.clearaSettlementAdapter;
const KEY = keccak256(toHex("run-1"));
const KEYID = keyIdOf(11155111n, ORIGIN, KEY);

function committedLog(id: Hex, block: bigint, logIndex = 0, reclaimAfter = 2_000_000_000n) {
  return {
    address: GATE, blockNumber: block, logIndex, transactionHash: keccak256(toHex(`c${id}`)),
    topics: [TOPICS.committed, id, pad(ME), pad(BOB)],
    data: encodeAbiParameters(
      [{ type: "uint256" }, { type: "address" }, { type: "bytes32" }, { type: "address" }, { type: "uint128" }, { type: "uint128" }, { type: "uint64" }, { type: "uint256" }],
      [11155111n, ORIGIN, KEY, DEPLOYMENTS.live.baseSepolia.talosTestUsdc, 5_000_000n, 0n, reclaimAfter, 0n],
    ),
  };
}
function provenLog(block: bigint, eventId: Hex = keccak256(toHex("ev"))) {
  return {
    address: GATE, blockNumber: block, logIndex: 0, transactionHash: keccak256(toHex(`p${block}`)),
    topics: [TOPICS.proven, eventId, KEYID, TOPICS.clearaSettlementExecuted],
    data: encodeAbiParameters([{ type: "uint256" }, { type: "bytes32" }], [7n, keccak256(toHex("origin"))]),
  };
}
function wracklinedLog(id: Hex, block: bigint) {
  return {
    address: GATE, blockNumber: block, logIndex: 1, transactionHash: keccak256(toHex(`w${block}`)),
    topics: [TOPICS.wracklined, id, keccak256(toHex("ev")), pad(BOB)],
    data: encodeAbiParameters([{ type: "address" }, { type: "uint128" }, { type: "uint256" }, { type: "bytes32" }, { type: "bool" }], [DEPLOYMENTS.live.baseSepolia.talosTestUsdc, 5_000_000n, 7n, keccak256(toHex("origin")), true]),
  };
}

function fakeClient(head: bigint, logs: ReturnType<typeof committedLog>[], fail: (from: bigint) => boolean = () => false) {
  const getLogs = vi.fn(async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) => {
    if (toBlock - fromBlock + 1n > 200n) throw new Error("range too large");
    if (fail(fromBlock)) throw new Error("HTTP 429");
    return logs.filter((l) => l.blockNumber >= fromBlock && l.blockNumber <= toBlock);
  });
  const getBlock = vi.fn(async ({ blockNumber }: { blockNumber: bigint }) => ({ timestamp: 1_796_400_000n + (blockNumber - GATE_DEPLOYED_AT_BLOCK) / 5n }));
  return { clients: { baseSepolia: { getBlockNumber: vi.fn(async () => head), getLogs, getBlock } } as unknown as Clients, getLogs, getBlock };
}

const B = GATE_DEPLOYED_AT_BLOCK;
const ID1 = keccak256(toHex("one"));
const ID2 = keccak256(toHex("two"));

beforeEach(() => window.localStorage.clear());

describe("readGateIndex", () => {
  it("walks 200-block windows from the deploy block to the head and decodes the gate's events", async () => {
    const f = fakeClient(B + 999n, [committedLog(ID1, B + 10n), provenLog(B + 500n), wracklinedLog(ID1, B + 700n), committedLog(ID2, B + 800n)]);
    const idx = await readGateIndex(f.clients, { useCache: false, pauseMs: 0, window: 200n });
    expect(f.getLogs).toHaveBeenCalledTimes(5);
    expect(f.getLogs.mock.calls.map((c) => c[0].fromBlock)).toEqual([B, B + 200n, B + 400n, B + 600n, B + 800n]);
    expect(idx.events.map((e) => e.kind)).toEqual(["Committed", "Proven", "Wracklined", "Committed"]);
    expect(idx).toMatchObject({ complete: true, missing: [], scannedTo: B + 999n, fromBlock: B });
  });

  it("a window that fails twice makes the index incomplete, and the cache stops before the gap", async () => {
    const f = fakeClient(B + 999n, [committedLog(ID1, B + 10n), committedLog(ID2, B + 650n)], (from) => from === B + 400n);
    const idx = await readGateIndex(f.clients, { pauseMs: 0, window: 200n });
    expect(idx.complete).toBe(false);
    expect(idx.missing).toEqual([{ from: B + 400n, to: B + 599n }]);
    expect(idx.scannedTo).toBe(B + 399n);
    // Events on both sides of the gap are shown, never the gap as "nothing happened".
    expect(idx.events).toHaveLength(2);
    const cached = JSON.parse(window.localStorage.getItem(`wrackline.gatelog.v1.${GATE.toLowerCase()}`)!);
    expect(BigInt(cached.scannedTo)).toBeLessThanOrEqual(B + 399n);
    expect(cached.events).toHaveLength(1);
  });

  it("a later read walks only the new blocks", async () => {
    const f = fakeClient(B + 399n, [committedLog(ID1, B + 10n)]);
    const first = await readGateIndex(f.clients, { useCache: false, pauseMs: 0, window: 200n });
    const g = fakeClient(B + 799n, [committedLog(ID1, B + 10n), committedLog(ID2, B + 650n)]);
    const second = await readGateIndex(g.clients, { prev: first, pauseMs: 0, window: 200n });
    expect(g.getLogs.mock.calls.map((c) => c[0].fromBlock)).toEqual([B + 400n, B + 600n]);
    expect(second.events.map((e) => String(e.args.commitmentId))).toEqual([ID1, ID2]);
  });
});

describe("derived views", () => {
  it("commitment states follow the gate's rules: a proof recorded after the commit, then the receipt", async () => {
    const f = fakeClient(B + 999n, [provenLog(B + 5n, keccak256(toHex("early"))), committedLog(ID1, B + 10n), committedLog(ID2, B + 20n), provenLog(B + 500n), wracklinedLog(ID1, B + 700n)]);
    const cs = commitmentsOf(await readGateIndex(f.clients, { useCache: false, pauseMs: 0, window: 200n }));
    const one = cs.find((c) => c.id === ID1.toLowerCase())!;
    const two = cs.find((c) => c.id === ID2.toLowerCase())!;
    expect(one.state).toBe("released");
    expect(two.state).toBe("proven");
    expect(two.provenBy?.eventId).toBe(keccak256(toHex("ev")));
    expect(stateCounts(cs)).toEqual({ funded: 0, proven: 1, released: 1, reclaimed: 0 });
  });

  it("a proof recorded before the commit does not count", async () => {
    const f = fakeClient(B + 199n, [provenLog(B + 5n), committedLog(ID1, B + 10n)]);
    expect(commitmentsOf(await readGateIndex(f.clients, { useCache: false, pauseMs: 0, window: 200n }))[0]!.state).toBe("funded");
  });

  it("the hourly series uses block times and counts what it could not place", async () => {
    const f = fakeClient(B + 999n, [provenLog(B + 500n), wracklinedLog(ID1, B + 700n)]);
    const idx = await readGateIndex(f.clients, { useCache: false, pauseMs: 0, window: 200n });
    const s = hourlySeries(idx, 1_796_400_000 + 3 * 3600);
    expect(s.unplaced).toBe(0);
    expect(s.buckets.reduce((n, b) => n + b.proven, 0)).toBe(1);
    expect(s.buckets.reduce((n, b) => n + b.released, 0)).toBe(1);
    const missingTime = { ...idx, times: { [idx.fromBlock.toString()]: idx.times[idx.fromBlock.toString()]! } };
    expect(hourlySeries(missingTime, 1_796_400_000 + 3600).unplaced).toBe(2);
  });
});
