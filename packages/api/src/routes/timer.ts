import { createRoute, z } from "@hono/zod-openapi";
import { changeTimer, getTimer, resumeTimer, startTimer, stopTimer, type Database } from "@huygen/domain";
import { createRouter } from "../router";
import { EntryDetails, Problem, TimeEntry, date, invalidInput, json, unauthenticated } from "../schemas";

const TimerDetails = EntryDetails.openapi("TimerDetails");

const TimerChange = EntryDetails.omit({ date: true }).openapi("TimerChange");

const Resumption = z
  .object({ today: date.openapi({ description: "The local date of the client; only an entry of this date can be resumed" }) })
  .openapi("Resumption");

const noRunningTimer = {
  404: { description: "No timer is running", content: json(Problem) },
} as const;

const get = createRoute({
  method: "get",
  path: "/v1/timer",
  summary: "Show the running time entry of the user, if a timer runs",
  responses: {
    200: { description: "The running entry, or null", content: json(z.object({ timer: TimeEntry.nullable() })) },
    ...unauthenticated,
  },
});

const start = createRoute({
  method: "post",
  path: "/v1/timer",
  summary:
    "Start a timer: a running time entry on a project, without a duration, on the date the client sends as its local date; a timer that runs is stopped first",
  request: { body: { content: json(TimerDetails), required: true } },
  responses: {
    201: { description: "The running entry", content: json(TimeEntry) },
    ...invalidInput,
    ...unauthenticated,
  },
});

const stop = createRoute({
  method: "post",
  path: "/v1/timer/stop",
  summary:
    "Stop the running timer; the entry gets the elapsed time rounded half up to whole minutes, at least one minute and at most 24 hours, and keeps its date",
  responses: {
    200: { description: "The stopped entry", content: json(TimeEntry) },
    ...noRunningTimer,
    ...unauthenticated,
  },
});

const change = createRoute({
  method: "patch",
  path: "/v1/timer",
  summary:
    "Change the project, task and note of the running entry; its duration cannot change while it runs. Moved to another project, it takes that project's current hourly rate",
  request: { body: { content: json(TimerChange), required: true } },
  responses: {
    200: { description: "The running entry", content: json(TimeEntry) },
    ...noRunningTimer,
    ...invalidInput,
    ...unauthenticated,
  },
});

const resume = createRoute({
  method: "post",
  path: "/v1/time-entries/{id}/resume",
  summary:
    "Resume the timer on a stopped entry of today that is not on an invoice and has less than 24 hours; a timer that runs is stopped first. When it stops, the new run's minutes, rounded as in any stop, are added to the entry, which stays at most 24 hours",
  request: {
    params: z.object({ id: z.string().openapi({ format: "uuid" }) }),
    body: { content: json(Resumption), required: true },
  },
  responses: {
    200: { description: "The running entry", content: json(TimeEntry) },
    404: { description: "The user has no such time entry in this workspace", content: json(Problem) },
    409: {
      description: "The entry is on an invoice, runs already, has 24 hours or is not of today",
      content: json(Problem),
    },
    ...invalidInput,
    ...unauthenticated,
  },
});

export function timerRoutes(database: Database) {
  return createRouter()
    .openapi(get, async (c) => {
      return c.json({ timer: await getTimer(database, c.get("actor")) }, 200);
    })
    .openapi(start, async (c) => {
      return c.json(await startTimer(database, c.get("actor"), c.req.valid("json")), 201);
    })
    .openapi(stop, async (c) => {
      return c.json(await stopTimer(database, c.get("actor")), 200);
    })
    .openapi(change, async (c) => {
      return c.json(await changeTimer(database, c.get("actor"), c.req.valid("json")), 200);
    })
    .openapi(resume, async (c) => {
      return c.json(await resumeTimer(database, c.get("actor"), c.req.valid("param").id, c.req.valid("json")), 200);
    });
}
