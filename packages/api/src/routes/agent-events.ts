import { createRoute, z } from "@hono/zod-openapi";
import { agentEventKinds, agentPlaceKinds, reportAgentEvent, type Database } from "@huygen/domain";
import { createRouter } from "../router";
import { invalidInput, json, Problem, withMachineToken } from "../schemas";

export const AgentPlace = z
  .object(
    {
      kind: z.enum(agentPlaceKinds).openapi({ description: "repository inside a git repository with a remote, folder otherwise" }),
      id: z.string().openapi({
        description: "For a repository at github.com its owner and name, for one elsewhere its host with them, for a folder the last part of its path; at most 500 characters",
        example: "acme/portal",
      }),
      name: z.string().openapi({ description: "The name to show; at most 500 characters", example: "acme/portal" }),
    },
    { error: "Give the place as a repository or a folder, with an id and a name." },
  )
  .openapi("AgentPlace");

const AgentEvent = z
  .object({
    agent: z.string().openapi({ description: "The name of the coding agent; at most 200 characters", example: "Claude Code" }),
    sessionId: z.string().openapi({ description: "The agent's own id of the session; at most 200 characters" }),
    kind: z.enum(agentEventKinds).openapi({ description: "What happened: the session started, the user or a script sent a prompt, the agent stopped, the agent is still at work, or the session ended" }),
    at: z.iso.datetime({ offset: true, error: "Give the time on the machine as an ISO 8601 date and time with its offset." }).openapi({
      description: "The time on the machine. Within 5 minutes of the time Huygen receives the event it counts; otherwise the time of receipt does",
      example: "2026-12-22T09:59:58Z",
    }),
    place: AgentPlace,
    branch: z.string().nullish().openapi({ description: "The git branch; leave it out or null without one. At most 500 characters", example: "main" }),
  })
  .openapi("AgentEvent");

const report = createRoute({
  method: "post",
  path: "/v1/agent-events",
  summary: "Report an agent event with the token of a machine",
  description:
    "There is no field for the text of a prompt or an answer. Fields that are not listed here are dropped: Huygen neither stores nor logs them. An event with the same machine, agent, session, kind and time as one reported before is not stored again.",
  security: withMachineToken,
  request: { body: { content: json(AgentEvent), required: true } },
  responses: {
    204: { description: "The event is stored, or was already" },
    401: { description: "There is no token, or it is unknown or revoked", content: json(Problem) },
    ...invalidInput,
    429: { description: "The machine reported more events within a minute than Huygen takes; Retry-After says in how many seconds to try again", content: json(Problem) },
  },
});

export function agentEventRoutes(database: Database) {
  return createRouter().openapi(report, async (c) => {
    const { at, branch, ...event } = c.req.valid("json");
    await reportAgentEvent(database, c.get("machine"), { ...event, at: new Date(at), branch: branch ?? null });
    return c.body(null, 204);
  });
}
