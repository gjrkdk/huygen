import { createRoute, z } from "@hono/zod-openapi";
import { addTimeEntry, changeTimeEntry, deleteTimeEntry, listTimeEntries, type Database } from "@huygen/domain";
import { createRouter } from "../router";
import { EntryDetails, Problem, TimeEntry, date, invalidInput, json, unauthenticated } from "../schemas";

const TimeEntryDetails = EntryDetails.extend({
  duration: z.string().openapi({
    description: "Hours and minutes such as 1:30, or decimal hours such as 1.5; more than zero, at most 24 hours",
    example: "1:30",
  }),
}).openapi("TimeEntryDetails");

const Day = z
  .object({
    date,
    totalMinutes: z.number().openapi({ example: 450 }),
    entries: z.array(TimeEntry),
  })
  .openapi("Day");

const entryId = z.object({ id: z.string().openapi({ format: "uuid" }) });

const notFound = {
  404: { description: "The user has no such time entry in this workspace", content: json(Problem) },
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
    "List the time entries of the user, grouped by day, newest day first, with the total per day; a running entry counts with the minutes it had before its current run, which is zero unless it was resumed",
  responses: {
    200: { description: "The days with entries", content: json(z.object({ days: z.array(Day) })) },
    ...unauthenticated,
  },
});

const add = createRoute({
  method: "post",
  path: "/v1/time-entries",
  summary: "Add a time entry on a project; it keeps a copy of the project's hourly rate valid on the entry's date",
  request: { body: { content: json(TimeEntryDetails), required: true } },
  responses: {
    201: { description: "The time entry was added", content: json(TimeEntry) },
    ...invalidInput,
    ...unauthenticated,
  },
});

const change = createRoute({
  method: "put",
  path: "/v1/time-entries/{id}",
  summary:
    "Change the project, task, date, duration and note of a time entry that is not on an invoice and not running; with another project or date, it takes the project's hourly rate valid on that date, otherwise its copied rate stays",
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
  summary: "Delete a time entry that is not on an invoice; deleting a running entry discards its timer and the whole entry, also the minutes it had before a resume",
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
      return c.json({ days: await listTimeEntries(database, c.get("actor")) }, 200);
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
