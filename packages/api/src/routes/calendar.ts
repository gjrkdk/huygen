import { createRoute, z } from "@hono/zod-openapi";
import {
  approveAllCalendarSuggestions,
  approveCalendarSuggestion,
  calendarProviders,
  connectionStatuses,
  eventCalendars,
  ignoreCalendarSuggestion,
  listCalendarSuggestions,
  type Calendar,
  type CalendarConnection,
  type Database,
  type Identity,
} from "@huygen/domain";
import { createRouter } from "../router";
import { date, invalidInput, json, Problem, TimeEntry, timeZone, unauthenticated } from "../schemas";
import { ProviderRedirect, sendTo } from "./sign-in-providers";

export interface CalendarSetUp {
  calendar: Calendar;
  connections: (requestHeaders: Headers) => Promise<CalendarConnection[]>;
}

const CalendarConnections = z
  .object({
    calendars: z
      .array(
        z.object({
          provider: z.enum(calendarProviders),
          status: z.enum(connectionStatuses).openapi({
            description:
              "not_connected before the user connects it; connected while Huygen can read it; disconnected when its access can no longer be refreshed, so it needs connecting again",
          }),
        }),
      )
      .openapi({ description: "The calendars the user can connect on this server: Google and Microsoft, each only when its keys are set" }),
  })
  .openapi("CalendarConnections");

export const SuggestionDay = z
  .object({
    date: date.openapi({ description: "The day asked; the suggestions cover it and the 7 days before it" }),
    timeZone,
  })
  .openapi("SuggestionDay");

const eventId = z.object({ eventId: z.string().openapi({ description: "The id of the event in the calendar" }) });

const SuggestionApproval = SuggestionDay.extend({
  projectId: z.string().openapi({ format: "uuid" }),
  taskId: z.string().nullish().openapi({ format: "uuid", description: "A task available on the project; leave it out or null for no task" }),
  start: z.string().optional().openapi({ description: "Another start on the event's day in the user's time zone; give it with end, or leave both out for the event's times", example: "14:00" }),
  end: z.string().optional().openapi({ description: "Another end on the event's day in the user's time zone, later than start", example: "15:30" }),
  note: z.string().nullish().openapi({ description: "Another note, or null for none; leave it out for the event's title" }),
}).openapi("SuggestionApproval");

export const CalendarSuggestion = z
  .object({
    eventId: z.string(),
    calendar: z.enum(eventCalendars).openapi({ description: "The calendar the event comes from: google, microsoft, or link for a calendar link" }),
    calendarName: z.string().nullable().openapi({ description: "The name of the calendar behind the calendar link, or null for a Google or Microsoft calendar", example: "Work" }),
    title: z.string().openapi({ description: "The event's title, which becomes the note of the hour", example: "Acme workshop" }),
    date: date.openapi({ description: "The day the event starts in the user's time zone" }),
    start: z.string().openapi({ description: "The start in the user's time zone", example: "14:00" }),
    end: z.string().openapi({ description: "The end in the user's time zone", example: "15:30" }),
    minutes: z.number().int(),
    startsAt: z.string().openapi({ format: "date-time" }),
    endsAt: z.string().openapi({ format: "date-time" }),
    projectId: z.string().nullable().openapi({
      format: "uuid",
      description:
        "The project last chosen in this workspace for an event of the same recurring series, else for an event with the same title, else null",
    }),
    taskId: z.string().nullable().openapi({ format: "uuid", description: "The task chosen with that project, when it is still available on it" }),
  })
  .openapi("CalendarSuggestion");

const noCalendar = { 409: { description: "The user has no calendar link and no connected calendar, or it needs connecting again", content: json(Problem) } };

const unavailable = { 503: { description: "A calendar could not be reached", content: json(Problem) } };

const notASuggestion = {
  404: { description: "The event is not a suggestion of that day for the user, or it was approved or ignored already", content: json(Problem) },
};

const connections = createRoute({
  method: "get",
  path: "/v1/profile/calendars",
  summary: "List the calendars the signed in user can connect, and whether they are connected",
  responses: { 200: { description: "The calendars", content: json(CalendarConnections) }, ...unauthenticated },
});

const calendarProvider = z.object({
  provider: z.enum(calendarProviders).openapi({ description: "google, or microsoft for Microsoft 365 and outlook.com" }),
});

const connect = createRoute({
  method: "post",
  path: "/v1/profile/calendars/{provider}",
  summary: "Start connecting the user's Google or Microsoft calendar",
  description:
    "Asks the provider, in a consent of its own apart from signing in, for read access to the user's calendar, offline: from Google calendar.events.owned.readonly, from Microsoft Calendars.Read and offline_access. Only the account of the user's own email address connects; another comes back to /profile?provider=google-calendar or /profile?provider=microsoft-calendar with the error email_does_not_match. Connecting does not make the provider a way to sign in.",
  request: { params: calendarProvider },
  responses: {
    200: {
      description:
        "Where to send the user: the provider's own page to allow Huygen. The provider sends the user back to /api/auth/callback/google-calendar or /api/auth/callback/microsoft-calendar, which returns to /profile.",
      content: json(ProviderRedirect),
    },
    404: { description: "The provider is not set up on this server", content: json(Problem) },
    ...unauthenticated,
  },
});

const disconnect = createRoute({
  method: "delete",
  path: "/v1/profile/calendars/{provider}",
  summary: "Disconnect the user's Google or Microsoft calendar",
  description:
    "Revokes Huygen's access at Google and deletes the stored tokens. Microsoft offers apps no way to revoke a user's consent, so for Microsoft Huygen deletes its tokens and the user can remove Huygen from their Microsoft account. The approved and ignored events are kept, so they are not suggested again after connecting the calendar once more. Afterwards the calendar shows as not_connected and gives no suggestions.",
  request: { params: calendarProvider },
  responses: {
    204: { description: "Disconnected" },
    404: { description: "The provider is not set up on this server", content: json(Problem) },
    503: { description: "The provider could not be reached to revoke the access; the calendar stays connected", content: json(Problem) },
    ...unauthenticated,
  },
});

const list = createRoute({
  method: "get",
  path: "/v1/calendar-suggestions",
  summary: "List the user's calendar suggestions of a day and the 7 days before it",
  description:
    "Fetches the events of the user's primary Google calendar and default Microsoft calendar now, of each one connected, and adds those of the user's calendar links, read at most 5 minutes ago. An event in two calendar links is listed once. A link that is no longer shared gives no events. Left out: all day events, events the user declined, events marked as free, events that overlap an hour of the user in this workspace that has a start and an end, and events the user approved or ignored in any workspace. Suggestions belong to the user: nobody else in the workspace sees them.",
  request: { query: SuggestionDay },
  responses: {
    200: { description: "The suggestions, earliest first", content: json(z.object({ suggestions: z.array(CalendarSuggestion) })) },
    ...invalidInput,
    ...noCalendar,
    ...unavailable,
    ...unauthenticated,
  },
});

const approve = createRoute({
  method: "post",
  path: "/v1/calendar-suggestions/{eventId}/approve",
  summary: "Approve a calendar suggestion: it becomes an hour with source calendar on the project chosen",
  description:
    "The hour gets the event's times and its title as the note, unless other times or another note are given, and is added as any hour is, with the project's rate of that date. The event is not suggested again in any workspace, and the project and task chosen are suggested for events of the same series or title in this workspace from then on.",
  request: { params: eventId, body: { content: json(SuggestionApproval), required: true } },
  responses: {
    201: { description: "The hour", content: json(TimeEntry) },
    ...notASuggestion,
    ...invalidInput,
    ...noCalendar,
    ...unavailable,
    ...unauthenticated,
  },
});

const approveAll = createRoute({
  method: "post",
  path: "/v1/calendar-suggestions/approve-all",
  summary: "Approve every calendar suggestion of the day asked that has a project",
  description:
    "Approves, as they are suggested, the suggestions that start on the day asked and have a project; suggestions without a project and those of the 7 days before stay. Either all of them become hours or none does.",
  request: { body: { content: json(SuggestionDay), required: true } },
  responses: {
    201: { description: "The hours, earliest first", content: json(z.object({ timeEntries: z.array(TimeEntry) })) },
    ...notASuggestion,
    ...invalidInput,
    ...noCalendar,
    ...unavailable,
    ...unauthenticated,
  },
});

const ignore = createRoute({
  method: "post",
  path: "/v1/calendar-suggestions/{eventId}/ignore",
  summary: "Ignore a calendar suggestion; it is not suggested again in any workspace",
  request: { params: eventId, body: { content: json(SuggestionDay), required: true } },
  responses: {
    204: { description: "Ignored" },
    ...notASuggestion,
    ...invalidInput,
    ...noCalendar,
    ...unavailable,
    ...unauthenticated,
  },
});

export function calendarRoutes(database: Database, identity: Identity, { calendar, connections: connectionsOf }: CalendarSetUp) {
  return createRouter()
    .openapi(connections, async (c) => c.json({ calendars: await connectionsOf(c.req.raw.headers) }, 200))
    .openapi(connect, (c) => sendTo(c, identity.startConnectingCalendar(c.req.valid("param").provider, c.req.raw.headers)))
    .openapi(disconnect, async (c) => {
      await identity.disconnectCalendar(c.req.valid("param").provider, c.req.raw.headers);
      return c.body(null, 204);
    })
    .openapi(list, async (c) =>
      c.json({ suggestions: await listCalendarSuggestions(database, c.get("actor"), calendar, c.req.valid("query")) }, 200),
    )
    .openapi(approve, async (c) =>
      c.json(await approveCalendarSuggestion(database, c.get("actor"), calendar, { ...c.req.valid("json"), ...c.req.valid("param") }), 201),
    )
    .openapi(approveAll, async (c) =>
      c.json({ timeEntries: await approveAllCalendarSuggestions(database, c.get("actor"), calendar, c.req.valid("json")) }, 201),
    )
    .openapi(ignore, async (c) => {
      await ignoreCalendarSuggestion(database, c.get("actor"), calendar, { ...c.req.valid("json"), ...c.req.valid("param") });
      return c.body(null, 204);
    });
}
