import type { Actor, Database, Identity } from "@huygen/domain";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { Hono } from "hono";
import { z } from "zod";
import type { ApiEnv } from "./env";
import { ClientList, clientList } from "./routes/clients";

function names(items: { name: string }[]) {
  return items.map(({ name }) => name).join(", ");
}

export function clientListText({ clients }: { clients: { name: string }[] }) {
  if (clients.length === 0) return "The workspace has no clients yet.";
  if (clients.length === 1) return `The workspace has 1 client: ${names(clients)}.`;
  return `The workspace has ${clients.length} clients: ${names(clients)}.`;
}

function huygenServer(database: Database, actor: Actor) {
  const server = new McpServer({ name: "huygen", version: "0.1.0" });

  server.registerTool(
    "list_clients",
    {
      title: "List clients",
      description:
        "Lists the clients of the workspace by name, with their address, VAT number, tax treatment, invoice language, currency and invoice email addresses.",
      inputSchema: z.object({}),
      outputSchema: ClientList,
      annotations: { readOnlyHint: true },
    },
    async () => {
      const list = await clientList(database, actor);
      return { content: [{ type: "text", text: clientListText(list) }], structuredContent: list };
    },
  );

  return server;
}

export function mcpRoutes(database: Database, identity: Identity) {
  const handler = createMcpHandler(({ authInfo }) => huygenServer(database, authInfo?.extra?.actor as Actor));
  const protectedHandler = identity.protectMcp((request, actor) =>
    handler.fetch(request, { authInfo: { token: "", clientId: "", scopes: [], extra: { actor } } }),
  );
  return new Hono<ApiEnv>().on(["GET", "POST", "DELETE"], "/mcp", (c) => protectedHandler(c.req.raw));
}
