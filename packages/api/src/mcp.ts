import type { AccessLevel, Actor, CheckVat, Database, Identity } from "@huygen/domain";
import { createMcpHandler, McpServer, type RegisteredTool, type ToolAnnotations } from "@modelcontextprotocol/server";
import { Hono } from "hono";
import { z } from "zod";
import type { ApiEnv } from "./env";
import { registerWritingTools } from "./mcp-writing";
import { ClientList, clientList } from "./routes/clients";

function names(items: { name: string }[]) {
  return items.map(({ name }) => name).join(", ");
}

export function clientListText({ clients }: { clients: { name: string }[] }) {
  if (clients.length === 0) return "The workspace has no clients yet.";
  if (clients.length === 1) return `The workspace has 1 client: ${names(clients)}.`;
  return `The workspace has ${clients.length} clients: ${names(clients)}.`;
}

export function readOnlyRefusal(tool: string) {
  return `${tool} is refused: this app has read only access to the workspace, so it can only use the reading tools. To let it make changes, revoke it in the settings and connect it again with full access.`;
}

interface ToolConfig {
  annotations?: ToolAnnotations;
  inputSchema?: unknown;
  outputSchema?: unknown;
}

type RegisterTool = (name: string, config: ToolConfig, callback: unknown) => RegisteredTool;

export function accessBoundServer(access: AccessLevel) {
  const server = new McpServer({ name: "huygen", version: "0.1.0" });
  if (access === "full") return server;
  const register = server.registerTool.bind(server) as RegisterTool;
  const registerReadingOnly: RegisterTool = (name, config, callback) => {
    if (config.annotations?.readOnlyHint) return register(name, config, callback);
    return register(name, { ...config, inputSchema: undefined, outputSchema: undefined }, () => refused(name));
  };
  server.registerTool = registerReadingOnly as McpServer["registerTool"];
  return server;
}

function refused(tool: string) {
  return { isError: true, content: [{ type: "text", text: readOnlyRefusal(tool) }] };
}

function huygenServer(database: Database, actor: Actor, access: AccessLevel, checkVat: CheckVat) {
  const server = accessBoundServer(access);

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

  registerWritingTools(server, database, actor, checkVat);

  return server;
}

export function mcpRoutes(database: Database, identity: Identity, checkVat: CheckVat) {
  const serveAs = identity.protectMcp((request, { actor, access }) =>
    createMcpHandler(() => huygenServer(database, actor, access, checkVat)).fetch(request),
  );
  return new Hono<ApiEnv>().on(["GET", "POST", "DELETE"], "/mcp", (c) => serveAs(c.req.raw));
}
