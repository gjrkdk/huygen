import { createRoute, z } from "@hono/zod-openapi";
import {
  activityProviders,
  activitySuggestionKinds,
  approveActivitySuggestion,
  ignoreActivitySuggestion,
  listActivitySuggestions,
  momentKinds,
  NoActivitySourceConnected,
  type ActivitySource,
  type Calendar,
  type Database,
} from "@huygen/domain";
import { createRouter } from "../router";
import { date, invalidInput, json, Problem, TimeEntry, unauthenticated } from "../schemas";
import { SuggestionDay } from "./calendar";

const ActivityMoment = z
  .object({
    at: z.string().openapi({ format: "date-time" }),
    time: z.string().openapi({ description: "The time in the user's time zone", example: "09:32" }),
    kind: z.enum(momentKinds).openapi({ description: "What the user did" }),
    source: z.enum(activityProviders).openapi({ description: "Where the user did it" }),
    place: z.string().openapi({ description: "The repository, or the Linear team", example: "acme/portal" }),
    title: z.string().openapi({ description: "The title of the issue or pull request, or the first line of the commit message", example: "Fix the login" }),
    url: z.string().openapi({ format: "uri" }),
    madeWithAgent: z.boolean().openapi({ description: "Whether the commit names a coding agent as co-author" }),
  })
  .openapi("ActivityMoment");

const ActivitySuggestion = z
  .object({
    id: z.string().openapi({ description: "The id that approve and ignore take; it changes when the suggestion does" }),
    kind: z.enum(activitySuggestionKinds).openapi({ description: "block for a suggested entry with a start and an end, built from two or more moments" }),
    date: date.openapi({ description: "The day the suggestion starts in the user's time zone" }),
    start: z.string().openapi({ description: "The start in the user's time zone", example: "09:15" }),
    end: z.string().openapi({ description: "The end in the user's time zone", example: "10:45" }),
    minutes: z.number().int(),
    startsAt: z.string().openapi({ format: "date-time" }),
    endsAt: z.string().openapi({ format: "date-time" }),
    note: z.string().nullable().openapi({
      description: "The titles of the first two issues or pull requests among the moments, which become the note of the hour; null without any",
      example: "Fix the login",
    }),
    moments: z.array(ActivityMoment).openapi({ description: "What the suggestion rests on, earliest first" }),
  })
  .openapi("ActivitySuggestion");

const ActivitySuggestionApproval = SuggestionDay.extend({
  projectId: z.string().openapi({ format: "uuid" }),
  taskId: z.string().nullish().openapi({ format: "uuid", description: "A task available on the project; leave it out or null for no task" }),
  start: z.string().optional().openapi({ description: "Another start on the suggestion's day in the user's time zone, together with an end", example: "09:15" }),
  end: z.string().optional().openapi({ description: "Another end on the suggestion's day in the user's time zone, later than start", example: "10:45" }),
  note: z.string().nullish().openapi({ description: "Another note, or null for none; leave it out for the suggested note" }),
}).openapi("ActivitySuggestionApproval");

const suggestionId = z.object({ id: z.string().openapi({ description: "The id of the suggestion as listed for the same day" }) });

const notConnected = { 409: { description: "Nothing is connected to suggest hours from", content: json(Problem) } };

const calendarUnavailable = {
  503: { description: "The user's calendar could not be reached, so a suggestion could overlap a meeting", content: json(Problem) },
};

const notASuggestion = {
  404: { description: "Not a suggestion of that day for the user, or it changed, or it was approved or ignored already", content: json(Problem) },
};

const list = createRoute({
  method: "get",
  path: "/v1/activity-suggestions",
  summary: "List the user's activity suggestions of a day and the 7 days before it",
  description:
    "Fetches now what the user did themselves and groups it into blocks: moments in the same repository or Linear team at most 45 minutes apart. A block starts 15 minutes before its first moment and ends at its last, rounded to 5 minutes, and never overlaps another block, an hour of the user in this workspace that has a start and an end, or an event that is a calendar suggestion. Left out: moments inside those, single moments, and moments of a suggestion the user approved or ignored in any workspace. Suggestions belong to the user: nobody else in the workspace sees them.",
  request: { query: SuggestionDay },
  responses: {
    200: { description: "The suggestions, earliest first", content: json(z.object({ suggestions: z.array(ActivitySuggestion) })) },
    ...invalidInput,
    ...notConnected,
    ...calendarUnavailable,
    ...unauthenticated,
  },
});

const approve = createRoute({
  method: "post",
  path: "/v1/activity-suggestions/{id}/approve",
  summary: "Approve an activity suggestion: it becomes an hour with source activity on the project chosen",
  description:
    "The hour gets the suggestion's times and note, unless other times or another note are given, and is added as any hour is, with the project's rate of that date. Its moments are not suggested again in any workspace.",
  request: { params: suggestionId, body: { content: json(ActivitySuggestionApproval), required: true } },
  responses: {
    201: { description: "The hour", content: json(TimeEntry) },
    ...notASuggestion,
    ...invalidInput,
    ...notConnected,
    ...calendarUnavailable,
    ...unauthenticated,
  },
});

const ignore = createRoute({
  method: "post",
  path: "/v1/activity-suggestions/{id}/ignore",
  summary: "Ignore an activity suggestion; its moments are not suggested again in any workspace",
  request: { params: suggestionId, body: { content: json(SuggestionDay), required: true } },
  responses: {
    204: { description: "Ignored" },
    ...notASuggestion,
    ...invalidInput,
    ...notConnected,
    ...calendarUnavailable,
    ...unauthenticated,
  },
});

export function activityRoutes(database: Database, activity: ActivitySource | null, calendar: Calendar | null) {
  function connected() {
    if (!activity) throw new NoActivitySourceConnected();
    return { activity, calendar };
  }

  return createRouter()
    .openapi(list, async (c) => c.json({ suggestions: await listActivitySuggestions(database, c.get("actor"), connected(), c.req.valid("query")) }, 200))
    .openapi(approve, async (c) =>
      c.json(await approveActivitySuggestion(database, c.get("actor"), connected(), { ...c.req.valid("json"), ...c.req.valid("param") }), 201),
    )
    .openapi(ignore, async (c) => {
      await ignoreActivitySuggestion(database, c.get("actor"), connected(), { ...c.req.valid("json"), ...c.req.valid("param") });
      return c.body(null, 204);
    });
}
