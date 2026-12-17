import { createRoute, z } from "@hono/zod-openapi";
import { addTimeEntry, changeTimeEntry, deleteTimeEntry, getWeek, listTimeEntries, type Database } from "@huygen/domain";
import { createRouter } from "../router";
import { EntryDetails, Person, Problem, Task, TimeEntry, date, forbidden, invalidInput, json, personId, unauthenticated } from "../schemas";

const TimeEntryDetails = EntryDetails.extend({
  duration: z.string().openapi({
    description: "Hours and minutes such as 1:30, or decimal hours such as 1.5; more than zero, at most 24 hours",
    example: "1:30",
  }),
}).openapi("TimeEntryDetails");

const NewTimeEntry = TimeEntryDetails.extend({
  personId: personId.openapi({
    description:
      "Log the time for this member of the workspace, by user id; the entry is theirs and the audit log names the user who logged it. Leave it out for the user's own time. Only the owner and admins can log time for someone else",
  }),
}).openapi("NewTimeEntry");

const personFilter = z.object({
  personId: personId.openapi({
    description: "Only the time of this member, by user id; the owner and admins see everyone's time without it, a member sees their own",
  }),
});

const Day = z
  .object({
    date,
    totalMinutes: z.number().openapi({ example: 450 }),
    entries: z.array(TimeEntry),
  })
  .openapi("Day");

const WeekCell = z
  .object({
    date,
    totalMinutes: z.number().openapi({ description: "A running entry counts with the minutes it had before its current run, which is zero unless it was resumed", example: 90 }),
    editable: z.boolean().openapi({
      description:
        "Whether a duration can be typed into the cell: it holds no entry and its task is not archived, or it holds one entry that is not on an invoice and not running",
    }),
    entry: z
      .object({ id: z.uuid(), note: z.string().nullable() })
      .nullable()
      .openapi({ description: "The entry a typed duration changes; null when typing adds an entry or the cell is read only" }),
  })
  .openapi("WeekCell");

const Week = z
  .object({
    days: z.array(z.object({ date, totalMinutes: z.number().openapi({ example: 450 }) })).openapi({
      description: "Monday to Sunday, with the total per day",
    }),
    previousWeek: date.openapi({ description: "The Monday of the previous week" }),
    nextWeek: date.openapi({ description: "The Monday of the next week" }),
    totalMinutes: z.number().openapi({ example: 2400 }),
    rows: z.array(
      z.object({
        person: Person,
        project: TimeEntry.shape.project,
        task: Task.nullable(),
        cells: z.array(WeekCell).openapi({ description: "One per day, Monday to Sunday" }),
        totalMinutes: z.number().openapi({ example: 450 }),
      }),
    ),
  })
  .openapi("Week");

const entryId = z.object({ id: z.string().openapi({ format: "uuid" }) });

const notFound = {
  404: { description: "No such time entry in this workspace that the user may change: a member reaches only their own", content: json(Problem) },
} as const;

const onInvoice = {
  409: { description: "The time entry is on an invoice and can no longer be changed or deleted", content: json(Problem) },
} as const;

const onInvoiceOrRunning = {
  409: {
    description: "The time entry is on an invoice and can no longer be changed, or its timer runs",
    content: json(Problem),
  },
} as const;

const list = createRoute({
  method: "get",
  path: "/v1/time-entries",
  summary:
    "List the time entries, grouped by day, newest day first, with the total per day: for the owner and admins those of everyone in the workspace, for a member their own; a running entry counts with the minutes it had before its current run, which is zero unless it was resumed",
  request: { query: personFilter },
  responses: {
    200: { description: "The days with entries", content: json(z.object({ days: z.array(Day) })) },
    ...unauthenticated,
    ...forbidden,
  },
});

const week = createRoute({
  method: "get",
  path: "/v1/time-entries/week",
  summary:
    "Show the week, Monday to Sunday, that holds a date: one row per person, project and task with entries in that week, a cell per day, and totals per row, per day and for the week; for the owner and admins the time of everyone in the workspace, for a member their own",
  request: { query: personFilter.extend({ date: date.openapi({ description: "Any day of the week", example: "2026-12-04" }) }) },
  responses: {
    200: { description: "The week", content: json(Week) },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const add = createRoute({
  method: "post",
  path: "/v1/time-entries",
  summary: "Add a time entry on a project; it keeps a copy of the project's hourly rate valid on the entry's date",
  request: { body: { content: json(NewTimeEntry), required: true } },
  responses: {
    201: { description: "The time entry was added", content: json(TimeEntry) },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const change = createRoute({
  method: "put",
  path: "/v1/time-entries/{id}",
  summary:
    "Change the project, task, date, duration and note of a time entry that is not on an invoice and not running, of the user or, for the owner and admins, of anyone in the workspace; the entry stays with its person; with another project or date, it takes the project's hourly rate valid on that date, otherwise its copied rate stays",
  request: { params: entryId, body: { content: json(TimeEntryDetails), required: true } },
  responses: {
    200: { description: "The changed time entry", content: json(TimeEntry) },
    ...notFound,
    ...onInvoiceOrRunning,
    ...invalidInput,
    ...unauthenticated,
  },
});

const remove = createRoute({
  method: "delete",
  path: "/v1/time-entries/{id}",
  summary: "Delete a time entry that is not on an invoice, of the user or, for the owner and admins, of anyone in the workspace; deleting a running entry discards its timer and the whole entry, also the minutes it had before a resume",
  request: { params: entryId },
  responses: {
    204: { description: "The time entry was deleted" },
    ...notFound,
    ...onInvoice,
    ...unauthenticated,
  },
});

export function timeEntryRoutes(database: Database) {
  return createRouter()
    .openapi(list, async (c) => {
      return c.json({ days: await listTimeEntries(database, c.get("actor"), c.req.valid("query")) }, 200);
    })
    .openapi(week, async (c) => {
      const { date, ...filter } = c.req.valid("query");
      return c.json(await getWeek(database, c.get("actor"), date, filter), 200);
    })
    .openapi(add, async (c) => {
      return c.json(await addTimeEntry(database, c.get("actor"), c.req.valid("json")), 201);
    })
    .openapi(change, async (c) => {
      return c.json(await changeTimeEntry(database, c.get("actor"), c.req.valid("param").id, c.req.valid("json")), 200);
    })
    .openapi(remove, async (c) => {
      await deleteTimeEntry(database, c.get("actor"), c.req.valid("param").id);
      return c.body(null, 204);
    });
}
