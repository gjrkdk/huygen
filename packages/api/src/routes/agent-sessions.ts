import { createRoute, z } from "@hono/zod-openapi";
import { chooseProjectFromAgentSession, deleteAgentSession, listAgentSessions, neverSuggestPlaceOfAgentSession, type AgentDay as StoredDay, type Database } from "@huygen/domain";
import { createRouter } from "../router";
import { date, invalidInput, json, Problem, unauthenticated } from "../schemas";
import { placeKey } from "./activity";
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

const PlaceOfSession = AgentPlace.extend({
  projectId: z.string().nullable().openapi({ format: "uuid", description: "The project last chosen in this workspace for the place, from a session or a suggestion; null without one" }),
  taskId: z.string().nullable().openapi({ format: "uuid", description: "The task chosen with that project, when it is still available on it" }),
}).openapi("PlaceOfAgentSession");

const AgentSession = z
  .object({
    id: z.string().openapi({ description: "The id that delete and the choices for a place take; a session with work on two days has the same id on both" }),
    agent: z.string().openapi({ description: "The name of the coding agent", example: "Claude Code" }),
    machine: z.object({ id: z.uuid(), name: z.string().openapi({ example: "Laptop" }) }),
    ...times,
    minutes: z.int().openapi({ description: "The agent time of the session on this day: its work stretches together, in whole minutes" }),
    prompts: z.int().openapi({ description: "How many prompts were sent in the session on this day" }),
    endedWithoutStop: z.boolean().openapi({ description: "Whether one of the stretches ended without a stop" }),
    places: z.array(PlaceOfSession).openapi({ description: "Where the session worked on this day, in the order it got there, each with the project of this workspace it goes to" }),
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

const placeOfSession = z.object(placeKey).openapi({ description: "One of the places of the session" });

const ProjectOfAgentSession = z
  .object({
    place: placeOfSession,
    projectId: z.string().openapi({ format: "uuid" }),
    taskId: z.string().nullish().openapi({ format: "uuid", description: "A task available on the project; leave it out or null for no task" }),
  })
  .openapi("ProjectOfAgentSession");

const sessionId = z.object({ id: z.string().openapi({ description: "The id of the session as listed" }) });

const noSuchSession = { 404: { description: "The user has no such agent session", content: json(Problem) } };

const list = createRoute({
  method: "get",
  path: "/v1/agent-sessions",
  summary: "List the user's agent sessions of a day and the 7 days before it",
  description:
    "What the user's machines reported, as work stretches and agent time per day. It is read from what Huygen stored and asks no other service. Sessions belong to the user: nobody else sees them, the owner and admins included. Work at a place that is never suggested in this workspace is left out, of the agent time too. Agent time is insight and never an hour by itself.",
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
  request: { params: sessionId },
  responses: {
    204: { description: "The session and its events are deleted" },
    ...noSuchSession,
    ...unauthenticated,
  },
});

const chooseProject = createRoute({
  method: "put",
  path: "/v1/agent-sessions/{id}/project",
  summary: "Choose the project and task of a place the session worked at",
  description:
    "The choice is remembered for the place in this workspace, as approving an activity suggestion does: every session there shows it, and the next suggestion from there has it. It replaces an earlier choice, also that the place is never suggested.",
  request: { params: sessionId, body: { content: json(ProjectOfAgentSession), required: true } },
  responses: { 204: { description: "Remembered for the place" }, ...noSuchSession, ...invalidInput, ...unauthenticated },
});

const neverSuggest = createRoute({
  method: "post",
  path: "/v1/agent-sessions/{id}/never-suggest",
  summary: "Never suggest activity from a place of the session in this workspace, and leave its sessions out",
  description: "Replaces the project remembered for the place. What was reported stays. DELETE /v1/profile/never-suggested-places/{kind}/{id} undoes it.",
  request: { params: sessionId, body: { content: json(z.object({ place: placeOfSession }).openapi("PlaceNeverSuggested")), required: true } },
  responses: { 204: { description: "Never suggested from now on" }, ...noSuchSession, ...invalidInput, ...unauthenticated },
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
    .openapi(chooseProject, async (c) => {
      await chooseProjectFromAgentSession(database, c.get("actor"), { ...c.req.valid("json"), ...c.req.valid("param") });
      return c.body(null, 204);
    })
    .openapi(neverSuggest, async (c) => {
      await neverSuggestPlaceOfAgentSession(database, c.get("actor"), { ...c.req.valid("json"), ...c.req.valid("param") });
      return c.body(null, 204);
    })
    .openapi(remove, async (c) => {
      await deleteAgentSession(database, c.get("actor"), c.req.valid("param").id);
      return c.body(null, 204);
    });
}
