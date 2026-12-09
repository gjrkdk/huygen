import { createRoute, z } from "@hono/zod-openapi";
import { getTimer, startTimer, stopTimer, type Database } from "@huygen/domain";
import { createRouter } from "../router";
import { EntryDetails, Problem, TimeEntry, invalidInput, json, unauthenticated } from "../schemas";

const TimerDetails = EntryDetails.openapi("TimerDetails");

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
    404: { description: "No timer is running", content: json(Problem) },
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
    });
}
