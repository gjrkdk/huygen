import {
  listTeam,
  listUnbilledTime,
  progressFilters,
  summariseTime,
  type AccessLevel,
  type Actor,
  type CheckVat,
  type Database,
  type FetchReferenceRates,
  type Identity,
  type SuggestionSources,
} from "@huygen/domain";
import { createMcpHandler, McpServer, type RegisteredTool, type ToolAnnotations } from "@modelcontextprotocol/server";
import { Hono } from "hono";
import { z } from "zod";
import type { ApiEnv } from "./env";
import { toolResult } from "./mcp-result";
import { invoiceId, overdueToday, TimeSummary, UnbilledTime } from "./mcp-schemas";
import { clientListText, invoiceListText, invoiceText, projectListText, teamListText, timeSummaryText, unbilledTimeText } from "./mcp-texts";
import { registerActivityTools } from "./mcp-activity";
import { registerCalendarTools } from "./mcp-calendar";
import { registerConfirmingTools } from "./mcp-confirming";
import { registerInvoicingTools } from "./mcp-invoicing";
import { registerSendingTool, type SendingTransports } from "./mcp-sending";
import { registerWritingTools } from "./mcp-writing";
import { ClientList, clientList } from "./routes/clients";
import { Invoice, InvoiceList, invoiceDetail, invoiceList } from "./routes/invoices";
import { ProjectList, projectList } from "./routes/projects";
import { TeamMember } from "./routes/team";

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
  billing: boolean,
  suggestionSources: SuggestionSources,
) {
  const server = accessBoundServer(access);
  const readOnly = { readOnlyHint: true };

  server.registerTool(
    "list_clients",
    {
      title: "List clients",
      description:
        "Lists the clients of the workspace by name, with their address, VAT number, tax treatment, invoice language, currency and invoice email addresses. A member gets the names only.",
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
        "Lists the projects of the workspace by name, each with its client, its hourly rate valid today, every project and task rate with its start date, and the tasks available on it. A member gets the projects without rates.",
      inputSchema: z.object({}),
      outputSchema: ProjectList,
      annotations: readOnly,
    },
    () => toolResult(() => projectList(database, actor), projectListText),
  );

  server.registerTool(
    "list_team",
    {
      title: "List the team",
      description:
        "Lists the members of the workspace with their user id, name, email address and role, oldest first. The user id is the personId that log_time takes to log time for someone. Only the owner and admins can use it.",
      inputSchema: z.object({}),
      outputSchema: z.object({ members: z.array(TeamMember) }),
      annotations: readOnly,
    },
    () => toolResult(async () => ({ members: (await listTeam(database, actor)).members }), teamListText),
  );

  server.registerTool(
    "get_time_summary",
    {
      title: "Summarise time",
      description:
        "Sums the time of everyone in the workspace from one date to another, both included, per client and per project: all hours, the billable hours and their amount at the rates of the time entries, per currency. Time already on an invoice counts too. Optionally only one client or one project. A member gets only their own time, without amounts.",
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
        "Lists the time entries of the workspace that a draft invoice would take: not on an invoice yet, not running, and without a task or on a billable task; oldest first, each with its client, project, task, hourly rate, real minutes and the minutes a draft would invoice after the workspace's invoice rounding, and in total what draft invoices would bill before tax. Optionally only one client, and only from one date to another, both included. Only the owner and admins can use it.",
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
      inputSchema: z.object({ filter: z.enum(progressFilters).optional(), today: overdueToday }),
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
      inputSchema: z.object({ invoiceId, today: overdueToday }),
      outputSchema: Invoice,
      annotations: readOnly,
    },
    ({ invoiceId, today }) => toolResult(() => invoiceDetail(database, actor, invoiceId, today, fetchReferenceRates), invoiceText),
  );

  registerWritingTools(server, database, actor, checkVat, billing);
  registerCalendarTools(server, database, actor, suggestionSources.calendar);
  registerActivityTools(server, database, actor, suggestionSources);
  registerInvoicingTools(server, database, actor);
  registerConfirmingTools(server, database, actor, fetchReferenceRates);
  registerSendingTool(server, database, actor, { transports, billing });

  return server;
}

export function mcpRoutes(
  database: Database,
  identity: Identity,
  fetchReferenceRates: FetchReferenceRates,
  checkVat: CheckVat,
  transports: SendingTransports,
  billing: boolean,
  suggestionSources: SuggestionSources,
) {
  const serveAs = identity.protectMcp((request, { actor, access }) =>
    createMcpHandler(() => huygenServer(database, actor, access, fetchReferenceRates, checkVat, transports, billing, suggestionSources)).fetch(request),
  );
  return new Hono<ApiEnv>().on(["GET", "POST", "DELETE"], "/mcp", (c) => serveAs(c.req.raw));
}
