import { listAgentTime, summariseTime, type Actor, type Database, type TimeSummaryFilter } from "@huygen/domain";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { toolResult } from "./mcp-result";
import { TimeSummary } from "./mcp-schemas";
import { timeSummaryText } from "./mcp-texts";

async function summaryWithAgentTime(database: Database, actor: Actor, { timeZone, ...filter }: TimeSummaryFilter & { timeZone: string }) {
  const { from, to, clientId, projectId } = filter;
  const summary = await summariseTime(database, actor, filter);
  const agentTime = await listAgentTime(database, actor, { from, to, timeZone });
  return {
    ...summary,
    agentTime: agentTime.filter(
      ({ project }) => (projectId === undefined || project?.id === projectId) && (clientId === undefined || project?.client.id === clientId),
    ),
  };
}

export function registerTimeSummaryTool(server: McpServer, database: Database, actor: Actor) {
  server.registerTool(
    "get_time_summary",
    {
      title: "Summarise time",
      description:
        "Sums the time of everyone in the workspace from one date to another, both included, per client and per project: all hours, the billable hours and their amount at the rates of the time entries, per currency. Time already on an invoice counts too. Optionally only one client or one project. A member gets only their own time, without amounts. Next to the hours, agentTime gives how long coding agents worked in the period, per project and person: for the owner and admins of every member on the projects of this workspace, for a member only their own. The user's own agent time at places without a project shows to them alone, and only when no client or project is asked. Agent time is insight and never an hour by itself: it is not in the hours, the billable hours or the amounts, so never add it to them.",
      inputSchema: z.object({
        from: z.string().describe("The first day of the period as YYYY-MM-DD"),
        to: z.string().describe("The last day of the period as YYYY-MM-DD"),
        clientId: z.string().optional().describe("Only the time of this client, as list_clients gives it"),
        projectId: z.string().optional().describe("Only the time of this project, as list_projects gives it"),
        timeZone: z
          .string()
          .default("UTC")
          .describe("The user's time zone, an IANA name such as Europe/Amsterdam, for the days of their own agent time; UTC when left out. The days of other members' agent time are always in UTC"),
      }),
      outputSchema: TimeSummary,
      annotations: { readOnlyHint: true },
    },
    (filter) => toolResult(() => summaryWithAgentTime(database, actor, filter), timeSummaryText),
  );
}
