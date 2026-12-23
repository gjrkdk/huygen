import { createRoute, z } from "@hono/zod-openapi";
import {
  activityPlaceKinds,
  activityProviders,
  approveActivitySuggestion,
  approveAllSuggestions,
  ignoreActivitySuggestion,
  listActivitySuggestions,
  listNeverSuggestedPlaces,
  momentKinds,
  momentSources,
  neverSuggestActivityFrom,
  suggestPlaceAgain,
  type Database,
  type SuggestionSources,
} from "@huygen/domain";
import { createRouter } from "../router";
import { date, invalidInput, json, Problem, TimeEntry, unauthenticated } from "../schemas";
import { SuggestionDay } from "./calendar";

export const placeKey = {
  kind: z.enum(activityPlaceKinds).openapi({ description: "What the place is" }),
  id: z.string().openapi({ description: "The id of the place at its provider, or the name of the folder", example: "acme/portal" }),
};

const ActivityPlace = z
  .object({ ...placeKey, name: z.string().openapi({ example: "acme/portal" }) })
  .openapi("ActivityPlace");

const ActivityMoment = z
  .object({
    at: z.string().openapi({ format: "date-time" }),
    time: z.string().openapi({ description: "The time in the user's time zone", example: "09:32" }),
    kind: z.enum(momentKinds).openapi({ description: "What the user did" }),
    source: z.enum(momentSources).openapi({ description: "Where the user did it: at GitHub or Linear, or in a coding agent" }),
    agent: z.string().nullable().openapi({ description: "The name of the coding agent a prompt was sent to; null for GitHub and Linear", example: null }),
    place: z.string().openapi({ description: "The name of the repository, the folder of a prompt outside a repository, the Linear project, or the Linear team of an issue without a project", example: "acme/portal" }),
    title: z.string().nullable().openapi({ description: "The title of the issue or pull request, the first line of the commit message, or the branch of a prompt; null for a prompt without a branch", example: "Fix the login" }),
    url: z.string().nullable().openapi({ format: "uri", description: "Null for a prompt, which has no link" }),
    madeWithAgent: z.boolean().openapi({ description: "Whether the commit names a coding agent as co-author; such a commit is listed under an agent session or a block, as evidence only" }),
  })
  .openapi("ActivityMoment");

const suggestedFromMoments = {
  id: z.string().openapi({ description: "The id that approve and ignore take; it changes when the suggestion does" }),
  date: date.openapi({ description: "The day the suggestion starts, or the day of the first moment of a question, in the user's time zone" }),
  note: z.string().nullable().openapi({
    description: "The titles of the first two issues or pull requests among the moments, which become the note of the hour; with only prompts, their first two branches; null without any",
    example: "Fix the login",
  }),
  projectId: z.string().nullable().openapi({
    format: "uuid",
    description:
      "The project last chosen in this workspace for the repository, folder or Linear project, else for the Linear team, else null",
  }),
  taskId: z.string().nullable().openapi({ format: "uuid", description: "The task chosen with that project, when it is still available on it and the same for every place of the suggestion" }),
  places: z.array(ActivityPlace).openapi({ description: "The places that decide where the suggestion goes, each of which can be marked as never suggested: the repositories, folders and Linear projects, and the Linear team when the project has no choice of its own" }),
  moments: z.array(ActivityMoment).openapi({ description: "What the suggestion rests on, earliest first; a block also lists the commits made with a coding agent in the same place during its time that no agent session covers, which do not count for it" }),
};

const suggestedTimes = {
  start: z.string().openapi({ description: "The start in the user's time zone", example: "09:15" }),
  end: z.string().openapi({ description: "The end in the user's time zone", example: "10:45" }),
  minutes: z.number().int(),
  startsAt: z.string().openapi({ format: "date-time" }),
  endsAt: z.string().openapi({ format: "date-time" }),
};

const ActivityBlock = z
  .object({
    ...suggestedFromMoments,
    kind: z.literal("block").openapi({ description: "A suggested entry with a start and an end, built from two or more of the user's own moments" }),
    ...suggestedTimes,
  })
  .openapi("ActivityBlock");

const MomentQuestion = z
  .object({
    ...suggestedFromMoments,
    kind: z.literal("moment_question").openapi({
      description: "The question how long the work took: a single moment, or moments with less than 5 minutes left for a block. It has no times; approve takes the answer",
    }),
  })
  .openapi("MomentQuestion");

const GapQuestion = z
  .object({
    id: suggestedFromMoments.id,
    kind: z.literal("gap_question").openapi({
      description:
        "The question whether the user worked on the project in an empty stretch between two pieces of work on it, which rests on no moments; approve is the answer yes, ignore the answer no",
    }),
    date: date.openapi({ description: "The day of the stretch in the user's time zone" }),
    ...suggestedTimes,
    projectId: z.string().openapi({ format: "uuid", description: "The project of the work on both sides of the stretch" }),
    taskId: z.string().nullable().openapi({ format: "uuid", description: "The task of the work on both sides, when it is the same and still available on the project" }),
  })
  .openapi("GapQuestion");

const ActivitySuggestion = z.discriminatedUnion("kind", [ActivityBlock, MomentQuestion, GapQuestion]).openapi("ActivitySuggestion");

const SessionMoments = z
  .object({
    sessionId: z.string().openapi({ description: "The id of the agent session, as GET /v1/agent-sessions lists it" }),
    date: date.openapi({ description: "The day of the session the moments go with: the day their work stretch starts in the user's time zone" }),
    moments: z.array(ActivityMoment).openapi({ description: "What happened at GitHub, earliest first" }),
  })
  .openapi("SessionMoments");

export const ActivitySuggestions = z
  .object({
    suggestions: z.array(ActivitySuggestion),
    sessionMoments: z.array(SessionMoments).openapi({
      description:
        "What happened at GitHub under the user's name in a repository while an agent session worked there, per session and day. It belongs to the session and is in no suggestion; a moment during several sessions is listed under each",
    }),
    unavailableSources: z.array(z.enum(activityProviders)).openapi({
      description: "The connected sources that could not be reached or refused to answer now; the suggestions rest on the other sources only",
    }),
  })
  .openapi("ActivitySuggestions");

const ActivitySuggestionApproval = SuggestionDay.extend({
  projectId: z.string().openapi({ format: "uuid" }),
  taskId: z.string().nullish().openapi({ format: "uuid", description: "A task available on the project; leave it out or null for no task" }),
  start: z.string().optional().openapi({ description: "A start on the suggestion's day in the user's time zone, together with an end: other times for a block or a gap question, or the answer to a moment question", example: "09:15" }),
  end: z.string().optional().openapi({ description: "An end on the suggestion's day in the user's time zone, later than start", example: "10:45" }),
  duration: z.string().optional().openapi({ description: "How long the work took, as the answer to a moment question instead of a start and an end; a block and a gap question do not take it", example: "0:45" }),
  note: z.string().nullish().openapi({ description: "Another note, or null for none; leave it out for the suggested note" }),
}).openapi("ActivitySuggestionApproval");

const NeverSuggesting = SuggestionDay.extend({
  place: z.object(placeKey).openapi({ description: "One of the places of the suggestion" }),
}).openapi("NeverSuggesting");

const suggestionId = z.object({ id: z.string().openapi({ description: "The id of the suggestion as listed for the same day" }) });

const notConnected = { 409: { description: "Nothing is connected to suggest hours from, and the user has no machine where they type the prompts", content: json(Problem) } };

const calendarUnavailable = {
  503: { description: "The user's calendar could not be reached, so a suggestion could overlap a meeting", content: json(Problem) },
};

const suggestionUnavailable = {
  503: {
    description: "The user's calendar could not be reached, so a suggestion could overlap a meeting; or a source of activity could not be reached and the suggestion is not among those of the other sources",
    content: json(Problem),
  },
};

const notASuggestion = {
  404: { description: "Not a suggestion of that day for the user, or it changed, or it was approved or ignored already", content: json(Problem) },
};

const list = createRoute({
  method: "get",
  path: "/v1/activity-suggestions",
  summary: "List the user's activity suggestions of a day and the 7 days before it",
  description:
    "Fetches what the user did themselves at GitHub and Linear, or takes what it fetched for the user at most 5 minutes ago, adds the prompts reported by the machines where the user types the prompts, and groups it: moments at most 45 minutes apart that go to the same project, or for a place without a remembered project, that are in the same repository, folder, Linear project or Linear team. A group of two or more moments is a block, which starts 15 minutes before its first moment and ends at its last, rounded to 5 minutes, and never overlaps another block, an hour of the user in this workspace that has a start and an end, or an event that is a calendar suggestion. A single moment, or a group with less than 5 minutes left by those limits, is a moment question: it has no times and asks how long the work took. A commit that names a coding agent as co-author is not the user's own moment: it makes no block or question and changes none, and is only listed under a block from the same repository when it falls inside its time. Anything at GitHub in a repository during a work stretch of one of the user's agent sessions there, or at most a minute before or after it, belongs to that session: it is listed in sessionMoments and is in no suggestion. An empty stretch of 30 minutes up to 4 hours is a gap question when the work right before and right after it goes to the same project and starts on the same day: a block, an hour with a start and an end, a calendar suggestion or a single moment. Left out: moments inside those hours and events, moments in a place that is never suggested in this workspace, moments of a suggestion the user approved or ignored in any workspace, stretches the user ignored, and stretches next to a moment that was approved or ignored, unless an hour covers it or an hour on its project ends or starts at most 15 minutes from it with no other work in between. Suggestions belong to the user: nobody else in the workspace sees them. A source that cannot be reached is named in unavailableSources and does not keep the others from answering, but there are no gap questions until it can be reached again.",
  request: { query: SuggestionDay },
  responses: {
    200: { description: "The suggestions, earliest first", content: json(ActivitySuggestions) },
    ...invalidInput,
    ...notConnected,
    ...calendarUnavailable,
    ...unauthenticated,
  },
});

const approve = createRoute({
  method: "post",
  path: "/v1/activity-suggestions/{id}/approve",
  summary: "Approve an activity suggestion: it becomes an hour on the project chosen",
  description:
    "The hour of a block or a gap question gets its times, unless other times are given. A moment question needs either a start and an end or a duration, which gives an hour without a start and an end. The hour gets the suggested note, which a gap question does not have, unless another is given, and is added as any hour is, with the project's rate of that date. Its source is activity, but the hour of a gap question has the source of the way it was approved, such as api. The moments of a block or moment question are not suggested again in any workspace, and the project and task chosen are suggested for its places in this workspace from then on.",
  request: { params: suggestionId, body: { content: json(ActivitySuggestionApproval), required: true } },
  responses: {
    201: { description: "The hour", content: json(TimeEntry) },
    ...notASuggestion,
    ...invalidInput,
    ...notConnected,
    ...suggestionUnavailable,
    ...unauthenticated,
  },
});

const ignore = createRoute({
  method: "post",
  path: "/v1/activity-suggestions/{id}/ignore",
  summary: "Ignore an activity suggestion; its moments, or the stretch of a gap question, are not suggested again in any workspace",
  request: { params: suggestionId, body: { content: json(SuggestionDay), required: true } },
  responses: {
    204: { description: "Ignored" },
    ...notASuggestion,
    ...invalidInput,
    ...notConnected,
    ...suggestionUnavailable,
    ...unauthenticated,
  },
});

const neverSuggest = createRoute({
  method: "post",
  path: "/v1/activity-suggestions/{id}/never-suggest",
  summary: "Never suggest activity from a place of this suggestion again in this workspace",
  description: "Replaces the project remembered for the place, and leaves its agent sessions out in this workspace. DELETE /v1/profile/never-suggested-places/{kind}/{id} undoes it.",
  request: { params: suggestionId, body: { content: json(NeverSuggesting), required: true } },
  responses: {
    204: { description: "Never suggested from now on" },
    ...notASuggestion,
    ...invalidInput,
    ...notConnected,
    ...suggestionUnavailable,
    ...unauthenticated,
  },
});

const neverSuggested = createRoute({
  method: "get",
  path: "/v1/profile/never-suggested-places",
  summary: "List the places the user's activity is never suggested from in this workspace, and whose agent sessions are not shown in it",
  responses: {
    200: { description: "The places, by name", content: json(z.object({ places: z.array(ActivityPlace) })) },
    ...unauthenticated,
  },
});

const suggestAgain = createRoute({
  method: "delete",
  path: "/v1/profile/never-suggested-places/{kind}/{id}",
  summary: "Suggest activity from a place again and show its agent sessions; it starts without a project",
  request: { params: z.object(placeKey) },
  responses: { 204: { description: "The place is suggested again" }, ...invalidInput, ...unauthenticated },
});

const approveAll = createRoute({
  method: "post",
  path: "/v1/suggestions/approve-all",
  summary: "Approve every calendar and activity suggestion of the day asked that has a project",
  description:
    "Approves, as they are suggested, the calendar suggestions and the blocks of activity that start on the day asked and have a project; moment questions, gap questions, those without a project and those of the 7 days before stay. Either all of them become hours or none does. Works with only a calendar or only activity connected. While a source of activity cannot be reached, its suggestions stay.",
  request: { body: { content: json(SuggestionDay), required: true } },
  responses: {
    201: { description: "The hours, earliest first", content: json(z.object({ timeEntries: z.array(TimeEntry) })) },
    ...notASuggestion,
    ...invalidInput,
    ...notConnected,
    ...calendarUnavailable,
    ...unauthenticated,
  },
});

export function activityRoutes(database: Database, sources: SuggestionSources) {
  return createRouter()
    .openapi(list, async (c) => c.json(await listActivitySuggestions(database, c.get("actor"), sources, c.req.valid("query")), 200))
    .openapi(approve, async (c) =>
      c.json(await approveActivitySuggestion(database, c.get("actor"), sources, { ...c.req.valid("json"), ...c.req.valid("param") }), 201),
    )
    .openapi(ignore, async (c) => {
      await ignoreActivitySuggestion(database, c.get("actor"), sources, { ...c.req.valid("json"), ...c.req.valid("param") });
      return c.body(null, 204);
    })
    .openapi(neverSuggest, async (c) => {
      await neverSuggestActivityFrom(database, c.get("actor"), sources, { ...c.req.valid("json"), ...c.req.valid("param") });
      return c.body(null, 204);
    })
    .openapi(neverSuggested, async (c) => c.json({ places: await listNeverSuggestedPlaces(database, c.get("actor")) }, 200))
    .openapi(suggestAgain, async (c) => {
      await suggestPlaceAgain(database, c.get("actor"), c.req.valid("param"));
      return c.body(null, 204);
    })
    .openapi(approveAll, async (c) =>
      c.json({ timeEntries: await approveAllSuggestions(database, c.get("actor"), sources, c.req.valid("json")) }, 201),
    );
}
