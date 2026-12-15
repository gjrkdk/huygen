import {
  listUnbilledTime,
  progressFilters,
  summariseTime,
  type AccessLevel,
  type Actor,
  type CheckVat,
  type Database,
  type FetchReferenceRates,
  type Identity,
} from "@huygen/domain";
import { createMcpHandler, McpServer, type RegisteredTool, type ToolAnnotations } from "@modelcontextprotocol/server";
import { Hono } from "hono";
import { z } from "zod";
import type { ApiEnv } from "./env";
import { toolResult } from "./mcp-result";
import { TimeSummary, UnbilledTime } from "./mcp-schemas";
import { clientListText, invoiceListText, invoiceText, projectListText, timeSummaryText, unbilledTimeText } from "./mcp-texts";
import { registerConfirmingTools } from "./mcp-confirming";
import { registerSendingTool, type SendingTransports } from "./mcp-sending";
import { registerWritingTools } from "./mcp-writing";
import { ClientList, clientList } from "./routes/clients";
import { Invoice, InvoiceList, invoiceDetail, invoiceList } from "./routes/invoices";
import { ProjectList, projectList } from "./routes/projects";

const today = z
  .string()
  .optional()
  .describe(
    "The user's local date as YYYY-MM-DD, on which an invoice is overdue from the day after its due date. When left out, today's date in UTC is used.",
  );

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

function huygenServer(
  database: Database,
  actor: Actor,
  access: AccessLevel,
  fetchReferenceRates: FetchReferenceRates,
  checkVat: CheckVat,
  transports: SendingTransports,
) {
  const server = accessBoundServer(access);
  const readOnly = { readOnlyHint: true };

  server.registerTool(
    "list_clients",
    {
      title: "List clients",
      description:
        "Lists the clients of the workspace by name, with their address, VAT number, tax treatment, invoice language, currency and invoice email addresses.",
      inputSchema: z.object({}),
      outputSchema: ClientList,
      annotations: readOnly,
    },
    () => toolResult(() => clientList(database, actor), clientListText),
  );

  server.registerTool(
    "list_projects",
    {
      title: "List projects",
      description:
        "Lists the projects of the workspace by name, each with its client, its hourly rate valid today, every project and task rate with its start date, and the tasks available on it.",
      inputSchema: z.object({}),
      outputSchema: ProjectList,
      annotations: readOnly,
    },
    () => toolResult(() => projectList(database, actor), projectListText),
  );

  server.registerTool(
    "get_time_summary",
    {
      title: "Summarise time",
      description:
        "Sums the time of everyone in the workspace from one date to another, both included, per client and per project: all hours, the billable hours and their amount at the rates of the time entries, per currency. Time already on an invoice counts too. Optionally only one client or one project.",
      inputSchema: z.object({
        from: z.string().describe("The first day of the period as YYYY-MM-DD"),
        to: z.string().describe("The last day of the period as YYYY-MM-DD"),
        clientId: z.string().optional().describe("Only the time of this client, as list_clients gives it"),
        projectId: z.string().optional().describe("Only the time of this project, as list_projects gives it"),
      }),
      outputSchema: TimeSummary,
      annotations: readOnly,
    },
    (filter) => toolResult(() => summariseTime(database, actor, filter), timeSummaryText),
  );

  server.registerTool(
    "list_unbilled_time",
    {
      title: "List unbilled time",
      description:
        "Lists the time entries of the workspace that a draft invoice would take: not on an invoice yet, not running, and without a task or on a billable task; oldest first, each with its client, project, task, hourly rate, real minutes and the minutes a draft would invoice after the workspace's invoice rounding, and in total what draft invoices would bill before tax. Optionally only one client, and only from one date to another, both included.",
      inputSchema: z.object({
        clientId: z.string().optional().describe("Only the time of this client, as list_clients gives it"),
        from: z.string().optional().describe("The first day as YYYY-MM-DD"),
        to: z.string().optional().describe("The last day as YYYY-MM-DD"),
      }),
      outputSchema: UnbilledTime,
      annotations: readOnly,
    },
    (filter) => toolResult(() => listUnbilledTime(database, actor, filter), unbilledTimeText),
  );

  server.registerTool(
    "list_invoices",
    {
      title: "List invoices",
      description:
        "Lists the invoices and credit notes of the workspace, newest first, with their number, client, period, total and status: draft, finalised (not sent), sent, paid or overdue (sent, not paid and past its due date). The filter open keeps the sent invoices that are not paid, overdue or not; overdue keeps the overdue ones.",
      inputSchema: z.object({ filter: z.enum(progressFilters).optional(), today }),
      outputSchema: InvoiceList,
      annotations: readOnly,
    },
    ({ filter, today }) =>
      toolResult(
        () => invoiceList(database, actor, { progress: filter }, today),
        (list) => invoiceListText(list, filter),
      ),
  );

  server.registerTool(
    "get_invoice",
    {
      title: "Get an invoice",
      description:
        "Shows one invoice or credit note with its dates, its lines and the time entries on them, its totals, its status, its payment date and every send.",
      inputSchema: z.object({ invoiceId: z.string().describe("The id of the invoice, as list_invoices gives it"), today }),
      outputSchema: Invoice,
      annotations: readOnly,
    },
    ({ invoiceId, today }) => toolResult(() => invoiceDetail(database, actor, invoiceId, today, fetchReferenceRates), invoiceText),
  );

  registerWritingTools(server, database, actor, checkVat);
  registerConfirmingTools(server, database, actor);
  registerSendingTool(server, database, actor, transports);

  return server;
}

export function mcpRoutes(
  database: Database,
  identity: Identity,
  fetchReferenceRates: FetchReferenceRates,
  checkVat: CheckVat,
  transports: SendingTransports,
) {
  const serveAs = identity.protectMcp((request, { actor, access }) =>
    createMcpHandler(() => huygenServer(database, actor, access, fetchReferenceRates, checkVat, transports)).fetch(request),
  );
  return new Hono<ApiEnv>().on(["GET", "POST", "DELETE"], "/mcp", (c) => serveAs(c.req.raw));
}
