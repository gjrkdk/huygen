import {
  approveActivitySuggestion,
  ignoreActivitySuggestion,
  listActivitySuggestions,
  providerNames,
  type Actor,
  type Database,
  type SuggestionSources,
} from "@huygen/domain";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { formatDate } from "./format";
import { toolResult } from "./mcp-result";
import { listedDay, projectId, suggestionDay } from "./mcp-schemas";
import { counted, suggestedPeriod } from "./mcp-texts";
import { approvedText, ignoredText } from "./mcp-writing";
import { ActivitySuggestions } from "./routes/activity";
import { TimeEntry } from "./schemas";

type Listed = z.infer<typeof ActivitySuggestions>;
type ListedSuggestion = Listed["suggestions"][number];
type ListedSession = Listed["sessionMoments"][number];
type ListedMoment = Extract<ListedSuggestion, { kind: "block" }>["moments"][number];

const suggestionId = z.string().describe("The id of the suggestion, as list_activity_suggestions gives it for the same date; it changes when the suggestion does");

function momentLine({ time, kind, place, title, madeWithAgent, ...moment }: ListedMoment) {
  const from = moment.source === "agent" ? `from ${moment.agent}` : `on ${providerNames[moment.source]}`;
  const titled = title === null ? "" : `: ${title}`;
  const madeWith = madeWithAgent ? ", made with an agent" : "";
  return `- ${time}, ${kind.replaceAll("_", " ")} in ${place} ${from}${titled}${madeWith}`;
}

function whatIsSuggested(suggestion: ListedSuggestion) {
  switch (suggestion.kind) {
    case "block":
      return `${suggestion.start} to ${suggestion.end}`;
    case "moment_question":
      return "how long did this take?";
    case "gap_question":
      return `${suggestion.start} to ${suggestion.end}, did you work on this in between?`;
  }
}

function destinationText({ projectId, taskId }: ListedSuggestion) {
  if (projectId === null) return "";
  return taskId === null ? `, project ${projectId}` : `, project ${projectId}, task ${taskId}`;
}

function suggestionLines(suggestion: ListedSuggestion) {
  const moments = suggestion.kind === "gap_question" ? [] : suggestion.moments;
  return [`${formatDate(suggestion.date)}, ${whatIsSuggested(suggestion)} (suggestion ${suggestion.id}${destinationText(suggestion)})`, ...moments.map(momentLine)];
}

function sessionLines({ sessionId, date, moments }: ListedSession) {
  return [`${formatDate(date)}, at GitHub while an agent worked there, not suggested as the user's own work (agent session ${sessionId})`, ...moments.map(momentLine)];
}

function unavailableLines(sources: Listed["unavailableSources"]) {
  if (sources.length === 0) return [];
  const names = sources.map((source) => providerNames[source]).join(" and ");
  return [`${names} could not be reached: its activity is missing, and there are no questions about empty stretches.`];
}

function suggestionListText(date: string) {
  return ({ suggestions, sessionMoments, unavailableSources }: Listed) => {
    const period = suggestedPeriod(date);
    const heading = suggestions.length === 0 ? `There are no activity suggestions ${period}.` : `${counted(suggestions.length, "activity suggestion")} ${period}:`;
    return [heading, ...suggestions.flatMap(suggestionLines), ...sessionMoments.flatMap(sessionLines), ...unavailableLines(unavailableSources)].join("\n");
  };
}

export function registerActivityTools(server: McpServer, database: Database, actor: Actor, sources: SuggestionSources) {
  server.registerTool(
    "list_activity_suggestions",
    {
      title: "List activity suggestions",
      description:
        "Lists the user's own activity suggestions of a day and the 7 days before it, earliest first: what they did themselves at the connected GitHub and Linear, fetched at most 5 minutes ago, and the prompts they typed to a coding agent, that could become hours. A block has a start and an end and rests on two or more of the user's own moments, such as commits, reviews, status changes and prompts. A commit made with a coding agent is not one of them: it is only listed, marked, under a block from the same repository when it falls inside its time. What happened at GitHub in a repository while one of the user's agent sessions worked there is not suggested either: sessionMoments lists it per session and day. A moment_question, a single moment or moments too close to other work for a block, has no times: ask the user how long the work took. A gap_question is an empty stretch between two pieces of work on the same project: ask the user whether they worked on that project in between. Blocks and moment questions carry their moments, and the project and task the user last chose for the repository, folder, Linear project or Linear team in this workspace, or null; a gap question carries the project of the work on both sides, and its task when both have the same. list_projects gives their names. A source in unavailableSources could not be reached, so its activity is missing and there are no gap questions. When a connected calendar cannot be reached, the tool fails, because a suggestion could overlap a meeting. Left out: activity during an hour of the user in this workspace with a start and an end or during a calendar suggestion, places the user never wants suggested in this workspace, what the user approved or ignored in any workspace, and most empty stretches next to it. Nobody else in the workspace sees them. Nothing becomes an hour until approve_activity_suggestion is called.",
      inputSchema: z.object(suggestionDay),
      outputSchema: ActivitySuggestions,
      annotations: { readOnlyHint: true },
    },
    (day) => toolResult(() => listActivitySuggestions(database, actor, sources, day), suggestionListText(day.date)),
  );

  server.registerTool(
    "approve_activity_suggestion",
    {
      title: "Approve an activity suggestion",
      description:
        "Turns an activity suggestion into an hour of the user, on the project given and optionally a task, as log_time adds any hour: with the project's rate of that date, and refused as log_time is. The hour of a block gets its times, unless another start and end are given. A moment_question needs the user's answer: a duration, or a start and an end. Approving a gap_question is the answer yes and adds the stretch, unless another start and end are given. Pass on the taskId of the suggestion to keep its task. The hour gets the suggested note, which a gap question does not have, unless another is given. Its source is activity; the hour of a gap question has this app as its source, as with log_time. The moments of a block or moment question are not suggested again in any workspace, and the project and task chosen are suggested for its repositories, folders and Linear projects, or for the Linear team of an issue without a project, in this workspace from then on.",
      inputSchema: z.object({
        suggestionId,
        ...listedDay,
        projectId,
        taskId: z.string().optional().describe("A task available on the project, as list_projects gives it; leave it out for no task, also when the suggestion has one"),
        start: z.string().optional().describe("A start on the suggestion's day, as HH:MM in 24 hours in the user's time zone; give it with an end, or leave both out for the suggested times"),
        end: z.string().optional().describe("An end on the suggestion's day, as HH:MM in 24 hours, later than the start"),
        duration: z
          .string()
          .optional()
          .describe("Only for a moment_question, instead of a start and an end: how long the work took, as hours and minutes such as 0:45 or decimal hours such as 0.75"),
        note: z.string().nullable().optional().describe("Another note, or null for none; leave it out for the suggested note"),
      }),
      outputSchema: TimeEntry,
    },
    ({ suggestionId: id, ...approval }) => toolResult(() => approveActivitySuggestion(database, actor, sources, { ...approval, id }), approvedText),
  );

  server.registerTool(
    "ignore_activity_suggestion",
    {
      title: "Ignore an activity suggestion",
      description:
        "Ignores an activity suggestion of the user: it adds no hour, and its moments, or the empty stretch of a gap_question, are not suggested again in any workspace. For a gap_question it is the answer no.",
      inputSchema: z.object({ suggestionId, ...listedDay }),
      outputSchema: z.object({ suggestionId: z.string() }),
    },
    ({ suggestionId: id, ...day }) =>
      toolResult(
        async () => {
          await ignoreActivitySuggestion(database, actor, sources, { ...day, id });
          return { suggestionId: id };
        },
        () => ignoredText,
      ),
  );
}
