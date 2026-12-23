import { bookAgentSession, type Actor, type Database } from "@huygen/domain";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { formatDate, formatHours } from "./format";
import { toolResult } from "./mcp-result";
import { suggestionDay } from "./mcp-schemas";
import { counted, suggestedPeriod } from "./mcp-texts";
import { whatAndWhen } from "./mcp-writing";
import { AgentDays, agentDays } from "./routes/agent-sessions";
import { TimeEntry } from "./schemas";

type ListedDay = z.infer<typeof AgentDays>["days"][number];
type ListedSession = ListedDay["sessions"][number];

function placeText({ name, projectId, taskId }: ListedSession["places"][number]) {
  if (projectId === null) return name;
  return taskId === null ? `${name} (project ${projectId})` : `${name} (project ${projectId}, task ${taskId})`;
}

function bookingText({ booking }: ListedSession) {
  if (!booking) return "";
  return booking.timeEntry ? ", booked as the user's hours" : ", booked as the user's hours in another workspace";
}

function sessionLine(session: ListedSession) {
  const { id, agent, start, end, minutes, prompts, places, endedWithoutStop } = session;
  const withoutStop = endedWithoutStop ? ", ended without a stop or still at work" : "";
  const where = places.map(placeText).join(" and ");
  return `- ${start} to ${end}, ${agent} in ${where}: ${formatHours(minutes)}, ${counted(prompts, "prompt")} (session ${id})${withoutStop}${bookingText(session)}`;
}

function dayLines({ date, minutes, sideBySide, sessions }: ListedDay) {
  const inFull = sideBySide ? ", with sessions side by side that each count in full" : "";
  return [`${formatDate(date)}, ${formatHours(minutes)} of agent time${inFull}`, ...sessions.map(sessionLine)];
}

function sessionListText(date: string) {
  return ({ days }: z.infer<typeof AgentDays>) => {
    const period = suggestedPeriod(date);
    if (days.length === 0) return `There are no agent sessions ${period}.`;
    const sessionIds = new Set(days.flatMap(({ sessions }) => sessions.map(({ id }) => id)));
    return [`${counted(sessionIds.size, "agent session")} ${period}. Agent time is insight, not hours:`, ...days.flatMap(dayLines)].join("\n");
  };
}

export function registerAgentSessionTools(server: McpServer, database: Database, actor: Actor) {
  server.registerTool(
    "list_agent_sessions",
    {
      title: "List agent sessions",
      description:
        "Lists the user's own agent sessions of a day and the 7 days before it, per day, newest day first: which coding agent worked, where, on which branch, from when to when, how many prompts it got and its agent time, the time from each prompt until the agent stopped. endedWithoutStop marks a session whose agent crashed or may still be at work: its time counts until the last sign of life, so ask the user before booking it. Sessions side by side each count in full, so the agent time of a day can be more than the clock. Each place carries the project and task the user chose for it in this workspace, or null; list_projects gives their names. A session with work on two days shows on both, with the same id. booking is set while the hour exists that the user booked the session's day as; its timeEntry is null when they booked it in another workspace. Work at places the user never wants suggested in this workspace is left out. Nobody else in the workspace sees the sessions. Agent time is insight and never an hour by itself: only when the user says a session was their own work does book_agent_session add an hour.",
      inputSchema: z.object({
        date: z.string().describe("The day asked as YYYY-MM-DD; the sessions cover it and the 7 days before it"),
        timeZone: suggestionDay.timeZone,
      }),
      outputSchema: AgentDays,
      annotations: { readOnlyHint: true },
    },
    (day) => toolResult(() => agentDays(database, actor, day), sessionListText(day.date)),
  );

  server.registerTool(
    "book_agent_session",
    {
      title: "Book an agent session",
      description:
        "Books one day of an agent session as an hour of the user, for a session the user sat through; ask them first. Agent time is insight and never an hour by itself, and it stays as it is after booking. Without changes the hour runs from the first prompt to the end of the agent's last work that day, rounded outward to 5 minutes, on the project and task chosen for the place. It is added as log_time adds any hour, with the project's rate of that date, and refused as log_time is. Its source is agent. An overlap with other hours of the user does not stop it and is not reported. A session can be booked once per day, in one workspace, until that hour is deleted.",
      inputSchema: z.object({
        sessionId: z.string().describe("The id of the session, as list_agent_sessions gives it"),
        date: z.string().describe("The day of the session to book, as list_agent_sessions lists it, as YYYY-MM-DD"),
        timeZone: suggestionDay.timeZone,
        projectId: z
          .string()
          .optional()
          .describe("Another project than the one chosen for the place, as list_projects gives it; needed when none was chosen, or when the session worked at places that go to different projects"),
        taskId: z
          .string()
          .nullable()
          .optional()
          .describe("A task available on the project, as list_projects gives it, or null for none; left out, it is the task chosen for the place, or none when projectId is given"),
        start: z.string().optional().describe("Another start, as HH:MM in 24 hours in the user's time zone; give it with an end, or leave both out for the session's times"),
        end: z
          .string()
          .optional()
          .describe("Another end, as HH:MM in 24 hours. When the session worked past midnight, both times are on the side of midnight nearest to the session's times; otherwise it is later than the start"),
        note: z.string().nullable().optional().describe("What the time was spent on"),
      }),
      outputSchema: TimeEntry,
    },
    ({ sessionId: id, ...booking }) =>
      toolResult(
        () => bookAgentSession(database, actor, { ...booking, id }),
        (entry) => `Booked the agent session: logged ${whatAndWhen(entry)}.`,
      ),
  );
}
