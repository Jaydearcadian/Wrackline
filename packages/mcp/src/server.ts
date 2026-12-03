import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { createClients, type ClientOptions } from "@wrackline/sdk";
import { TOOLS } from "./tools.js";
import { toJson } from "./serialize.js";

export const SERVER_INSTRUCTIONS = [
  "Wrackline releases a pre-funded payout on one chain when a named event is proven on another. Testnet only. Not audited.",
  "These tools only READ chains or build UNSIGNED transactions. Nothing here signs or sends, and no key is ever held.",
  "State the limits when you report a result: ROUTED is not SETTLED; absence of an event cannot be detected; callback delivery has no acknowledgement; commit BEFORE the event; a watch or gate that owes money goes silent and missed events are not replayed.",
  "The live Cleara and Talos origins are the owner's unmodified code freshly deployed by the same operator. Never describe a result against them as an independent third party's event.",
  "The Cleara slice is the source-chain SETTLEMENT adapter only. It is not Cleara's clearing engine.",
  "If a tool result says UNVERIFIED, FAIL or warns of debt, say so. Do not summarise it as success.",
].join("\n");

/** Build the server. Exported so tests can drive it over an in-memory transport. */
export function createWracklineServer(opts: ClientOptions = {}): McpServer {
  const clients = createClients(opts);
  const server = new McpServer({ name: "wrackline", version: "0.1.0" }, { instructions: SERVER_INSTRUCTIONS });
  for (const t of TOOLS) {
    server.registerTool(
      t.name,
      {
        title: t.title,
        description: t.description,
        inputSchema: t.input,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      },
      async (args: Record<string, unknown>) => {
        try {
          const out = await t.run(clients, args);
          return { content: [{ type: "text" as const, text: JSON.stringify(toJson(out), null, 2) }] };
        } catch (e) {
          return { isError: true, content: [{ type: "text" as const, text: `${t.name} failed: ${e instanceof Error ? e.message : String(e)}` }] };
        }
      },
    );
  }
  return server;
}

export { z };
