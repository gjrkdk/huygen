import { createRoute, z } from "@hono/zod-openapi";
import { listAgentTime, type Database } from "@huygen/domain";
import { createRouter } from "../router";
import { date, forbidden, invalidInput, json, Person, personId, TimeEntry, timeZone, unauthenticated } from "../schemas";

export const AgentTime = z
  .object({
    person: Person,
    project: TimeEntry.shape.project.nullable().openapi({
      description: "The project of this workspace that the person chose for the places the agents worked at; null for the user's own agent time at places without a project",
    }),
    minutes: z.int().openapi({ description: "The work stretches together, in whole minutes; sessions side by side each count in full", example: 95 }),
  })
  .openapi("AgentTime");

const list = createRoute({
  method: "get",
  path: "/v1/agent-time",
  summary: "Show how long agents worked in a period, per project and member",
  description:
    "For the owner and admins the agent time of every member on the projects of this workspace, for a member their own. Agent time at places without a project here shows to the user alone, as one line without a project, and that at places never suggested here is left out. Agent time is insight: it is no part of the hours, the unbilled time or an invoice.",
  request: {
    query: z.object({
      from: date.openapi({ description: "The first day of the period", example: "2026-12-21" }),
      to: date.openapi({ description: "The last day of the period", example: "2026-12-27" }),
      timeZone: timeZone.openapi({ description: "The user's time zone, an IANA name, for the days of their own agent time. The days of other members are always in UTC, so that no time zone tells when they worked" }),
      personId: personId.openapi({ description: "Only the agent time of this member, by user id; the owner and admins see everyone's without it, a member sees their own" }),
    }),
  },
  responses: {
    200: { description: "The agent time, by project and then by person, the line without a project last", content: json(z.object({ agentTime: z.array(AgentTime) })) },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

export function agentTimeRoutes(database: Database) {
  return createRouter().openapi(list, async (c) => c.json({ agentTime: await listAgentTime(database, c.get("actor"), c.req.valid("query")) }, 200));
}
