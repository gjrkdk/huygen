import { createRoute, z } from "@hono/zod-openapi";
import { deleteAgentSession, listAgentSessions, type AgentDay as StoredDay, type Database } from "@huygen/domain";
import { createRouter } from "../router";
import { date, invalidInput, json, Problem, unauthenticated } from "../schemas";
import { AgentPlace } from "./agent-events";
import { SuggestionDay } from "./calendar";

const times = {
  start: z.string().openapi({ description: "The start in the user's time zone", example: "09:05" }),
  end: z.string().openapi({ description: "The end in the user's time zone, which can be past midnight", example: "09:20" }),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
};

const WorkStretch = z
  .object({
    ...times,
    place: AgentPlace.openapi({ description: "Where the prompt that opened the stretch was sent" }),
    branch: z.string().nullable().openapi({ description: "The git branch at that prompt; null without one", example: "main" }),
    prompts: z.int().openapi({ description: "How many prompts were sent in the stretch" }),
    endedWithoutStop: z.boolean().openapi({ description: "Whether no stop was reported: the agent crashed, was killed or is still at work. The stretch then ends at the last sign of life" }),
  })
  .openapi("WorkStretch");

const AgentSession = z
  .object({
    id: z.string().openapi({ description: "The id that delete takes; a session with work on two days has the same id on both" }),
    agent: z.string().openapi({ description: "The name of the coding agent", example: "Claude Code" }),
    machine: z.object({ id: z.uuid(), name: z.string().openapi({ example: "Laptop" }) }),
    ...times,
    minutes: z.int().openapi({ description: "The agent time of the session on this day: its work stretches together, in whole minutes" }),
    prompts: z.int().openapi({ description: "How many prompts were sent in the session on this day" }),
    endedWithoutStop: z.boolean().openapi({ description: "Whether one of the stretches ended without a stop" }),
    stretches: z.array(WorkStretch).openapi({ description: "The work stretches that start on this day, earliest first; each runs from a prompt until the agent stops" }),
  })
  .openapi("AgentSession");

const AgentDay = z
  .object({
    date: date.openapi({ description: "The day the work stretches start in the user's time zone" }),
    minutes: z.int().openapi({ description: "The agent time of the day: every session in full, so it can be more than the clock when sessions ran side by side" }),
    sideBySide: z.boolean().openapi({ description: "Whether sessions ran at the same time on this day" }),
    sessions: z.array(AgentSession).openapi({ description: "The sessions with a work stretch on this day, earliest first" }),
  })
  .openapi("AgentDay");

const list = createRoute({
  method: "get",
  path: "/v1/agent-sessions",
  summary: "List the user's agent sessions of a day and the 7 days before it",
  description:
    "What the user's machines reported, as work stretches and agent time per day. It is read from what Huygen stored and asks no other service. Sessions belong to the user: nobody else sees them, the owner and admins included. Agent time is insight and never an hour by itself.",
  request: { query: SuggestionDay.extend({ date: date.openapi({ description: "The day asked; the sessions cover it and the 7 days before it" }) }) },
  responses: {
    200: { description: "The days with agent sessions, newest first", content: json(z.object({ days: z.array(AgentDay) })) },
    ...invalidInput,
    ...unauthenticated,
  },
});

const remove = createRoute({
  method: "delete",
  path: "/v1/agent-sessions/{id}",
  summary: "Delete an agent session",
  description: "Deletes everything reported of the session, on every day.",
  request: { params: z.object({ id: z.string().openapi({ description: "The id of the session as listed" }) }) },
  responses: {
    204: { description: "The session and its events are deleted" },
    404: { description: "The user has no such agent session", content: json(Problem) },
    ...unauthenticated,
  },
});

function withTimesAsText<Timed extends { startsAt: Date; endsAt: Date }>({ startsAt, endsAt, ...rest }: Timed) {
  return { ...rest, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() };
}

function representation({ sessions, ...day }: StoredDay) {
  return { ...day, sessions: sessions.map((session) => ({ ...withTimesAsText(session), stretches: session.stretches.map(withTimesAsText) })) };
}

export function agentSessionRoutes(database: Database) {
  return createRouter()
    .openapi(list, async (c) => c.json({ days: (await listAgentSessions(database, c.get("actor"), c.req.valid("query"))).map(representation) }, 200))
    .openapi(remove, async (c) => {
      await deleteAgentSession(database, c.get("actor"), c.req.valid("param").id);
      return c.body(null, 204);
    });
}
