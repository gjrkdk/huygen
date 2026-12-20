import {
  addDays,
  approveCalendarSuggestion,
  ignoreCalendarSuggestion,
  listCalendarSuggestions,
  NoCalendarConnected,
  suggestedDaysBefore,
  type Actor,
  type Calendar,
  type Database,
} from "@huygen/domain";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { formatDate } from "./format";
import { toolResult } from "./mcp-result";
import { whatAndWhen } from "./mcp-writing";
import { CalendarSuggestion } from "./routes/calendar";
import { TimeEntry } from "./schemas";

type ListedSuggestion = z.infer<typeof CalendarSuggestion>;

const suggestionDay = {
  date: z.string().describe("The day asked as YYYY-MM-DD; the suggestions cover it and the 7 days before it"),
  timeZone: z.string().describe("The user's time zone, an IANA name such as Europe/Amsterdam"),
};

const eventId = z.string().describe("The event of the suggestion, as list_calendar_suggestions gives it");

const listedDay = {
  date: suggestionDay.date.describe("The date the suggestion was listed with, as YYYY-MM-DD"),
  timeZone: suggestionDay.timeZone,
};

const calendarNames = { google: "Google", microsoft: "Microsoft" } as const;

function suggestionLine({ date, start, end, title, calendar, eventId: id }: ListedSuggestion) {
  return `${formatDate(date)}, ${start} to ${end}, ${title} (${calendarNames[calendar]} event ${id})`;
}

function suggestionListText(date: string) {
  return ({ suggestions }: { suggestions: ListedSuggestion[] }) => {
    const period = `from ${formatDate(addDays(date, -suggestedDaysBefore))} to ${formatDate(date)}`;
    if (suggestions.length === 0) return `There are no calendar suggestions ${period}.`;
    const counted = suggestions.length === 1 ? "1 calendar suggestion" : `${suggestions.length} calendar suggestions`;
    return [`${counted} ${period}:`, ...suggestions.map(suggestionLine)].join("\n");
  };
}

export function registerCalendarTools(server: McpServer, database: Database, actor: Actor, calendar: Calendar | null) {
  function connected() {
    if (!calendar) throw new NoCalendarConnected();
    return calendar;
  }

  server.registerTool(
    "list_calendar_suggestions",
    {
      title: "List calendar suggestions",
      description:
        "Lists the user's own calendar suggestions of a day and the 7 days before it, earliest first: the events of their connected Google and Microsoft calendars, fetched now, that could become hours. Left out: all day events, declined events, events marked as free, events that overlap an hour of the user in this workspace with a start and an end, and events the user approved or ignored in any workspace. Each carries the project and task the user last chose for its series or title in this workspace, or null. Nobody else in the workspace sees them. Nothing becomes an hour until approve_calendar_suggestion is called.",
      inputSchema: z.object(suggestionDay),
      outputSchema: z.object({ suggestions: z.array(CalendarSuggestion) }),
      annotations: { readOnlyHint: true },
    },
    (day) => toolResult(async () => ({ suggestions: await listCalendarSuggestions(database, actor, connected(), day) }), suggestionListText(day.date)),
  );

  server.registerTool(
    "approve_calendar_suggestion",
    {
      title: "Approve a calendar suggestion",
      description:
        "Turns a calendar suggestion into an hour of the user with source calendar, on the project given and optionally a task, as log_time adds any hour: with the project's rate of that date, and refused as log_time is. The hour gets the event's times and its title as the note, unless another start and end or another note are given. The event is not suggested again in any workspace, and the project and task chosen are suggested for events of the same series or title in this workspace from then on.",
      inputSchema: z.object({
        eventId,
        ...listedDay,
        projectId: z.string().describe("The project, as list_projects gives it"),
        taskId: z.string().optional().describe("A task available on the project, as list_projects gives it; leave it out for no task"),
        start: z.string().optional().describe("Another start on the event's day, as HH:MM in 24 hours in the user's time zone; give it with an end, or leave both out for the event's times"),
        end: z.string().optional().describe("Another end on the event's day, as HH:MM in 24 hours, later than the start"),
        note: z.string().nullable().optional().describe("Another note, or null for none; leave it out for the event's title"),
      }),
      outputSchema: TimeEntry,
    },
    (approval) =>
      toolResult(
        () => approveCalendarSuggestion(database, actor, connected(), approval),
        (entry) => `Approved the suggestion: logged ${whatAndWhen(entry)}.`,
      ),
  );

  server.registerTool(
    "ignore_calendar_suggestion",
    {
      title: "Ignore a calendar suggestion",
      description: "Ignores a calendar suggestion of the user: it adds no hour, and the event is not suggested again in any workspace.",
      inputSchema: z.object({ eventId, ...listedDay }),
      outputSchema: z.object({ eventId: z.string() }),
    },
    (ignoring) =>
      toolResult(
        async () => {
          await ignoreCalendarSuggestion(database, actor, connected(), ignoring);
          return { eventId: ignoring.eventId };
        },
        () => "Ignored the suggestion; it is not suggested again.",
      ),
  );
}
