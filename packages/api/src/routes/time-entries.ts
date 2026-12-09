import { createRoute, z } from "@hono/zod-openapi";
import { addTimeEntry, changeTimeEntry, deleteTimeEntry, listTimeEntries, type Database } from "@huygen/domain";
import { createRouter } from "../router";
import { Money, Problem, Task, invalidInput, json, unauthenticated } from "../schemas";

const date = z.string().openapi({ description: "A calendar date as YYYY-MM-DD", example: "2026-12-04" });

export const TimerDetails = z
  .object({
    projectId: z.string().openapi({ format: "uuid" }),
    taskId: z.string().nullish().openapi({
      format: "uuid",
      description: "A task available on the project; leave it out, null or empty for no task",
    }),
    date,
    note: z.string().nullish().openapi({ example: "Kick-off meeting" }),
  })
  .openapi("TimerDetails");

const TimeEntryDetails = TimerDetails.extend({
  duration: z.string().openapi({
    description: "Hours and minutes such as 1:30, or decimal hours such as 1.5; more than zero, at most 24 hours",
    example: "1:30",
  }),
}).openapi("TimeEntryDetails");

export const TimeEntry = z
  .object({
    id: z.uuid(),
    date,
    durationMinutes: z
      .number()
      .nullable()
      .openapi({ description: "In whole minutes; null while the timer of the entry runs", example: 90 }),
    startsAt: z.iso
      .datetime()
      .nullable()
      .openapi({ description: "When the timer of the entry started; null for an entry added with a duration" }),
    note: z.string().nullable().openapi({ example: "Kick-off meeting" }),
    project: z.object({
      id: z.uuid(),
      name: z.string().openapi({ example: "Website" }),
      client: z.object({ id: z.uuid(), name: z.string().openapi({ example: "Acme" }) }),
    }),
    hourlyRate: Money.openapi({
      description: "The project's hourly rate when the entry was added or moved to that project",
    }),
    task: Task.nullable(),
    onInvoice: z.boolean().openapi({ description: "Whether the entry is on an invoice; then it can no longer be changed or deleted" }),
  })
  .openapi("TimeEntry");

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
    "List the time entries of the user, grouped by day, newest day first, with the total per day; a running entry counts as zero",
  responses: {
    200: { description: "The days with entries", content: json(z.object({ days: z.array(Day) })) },
    ...unauthenticated,
  },
});

const add = createRoute({
  method: "post",
  path: "/v1/time-entries",
  summary: "Add a time entry on a project; it keeps a copy of the project's current hourly rate",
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
    "Change the project, task, date, duration and note of a time entry that is not on an invoice and not running; moved to another project, it takes that project's current hourly rate, otherwise its copied rate stays",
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
  summary: "Delete a time entry that is not on an invoice; deleting a running entry discards its timer",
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
