import { createRoute, z } from "@hono/zod-openapi";
import { getReadOnlyState, getWorkspacePlan, type Database } from "@huygen/domain";
import { createRouter } from "../router";
import { LimitExcess, Problem, forbidden, json, unauthenticated } from "../schemas";

const WorkspacePlan = z
  .object({
    plan: z.enum(["free", "paid"]).openapi({
      description: "paid while the workspace has free access or a subscription that is active, trialing or past due; free otherwise",
      example: "paid",
    }),
    freeAccessUntil: z.iso.datetime().openapi({
      description: "Until when the workspace has the paid plan without a subscription",
      example: "2027-01-18T14:30:00.000Z",
    }),
    daysOfFreeAccessLeft: z.int().openapi({ description: "Whole days of free access left, a part of a day counting as one; 0 once it ended", example: 30 }),
  })
  .openapi("WorkspacePlan");

const show = createRoute({
  method: "get",
  path: "/v1/workspace/plan",
  summary: "Show the plan of the workspace",
  description: "For the owner and admins. Only on a server with billing set up, as the hosted version is.",
  responses: {
    200: { description: "The plan of the workspace", content: json(WorkspacePlan) },
    ...unauthenticated,
    ...forbidden,
    404: { description: "Billing is not set up on this server", content: json(Problem) },
  },
});

const ReadOnlyState = z
  .object({
    readOnly: z.boolean().openapi({
      description: "Whether every change is refused, because the workspace is on the free plan of a server with billing and above a limit of it",
      example: true,
    }),
    excesses: z.array(LimitExcess).openapi({ description: "Each limit of the free plan the workspace is above; empty when it is not read only" }),
    canUpgrade: z.boolean().openapi({ description: "Whether the session is the owner, who can upgrade or remove members" }),
  })
  .openapi("ReadOnlyState");

const showReadOnly = createRoute({
  method: "get",
  path: "/v1/workspace/read-only",
  summary: "Show whether the workspace is read only",
  description:
    "For every member. A workspace on the free plan that is above a limit of it can be read and exported, but every change is refused until the owner upgrades or brings it back within the limits. Without billing on the server it is never read only.",
  responses: {
    200: { description: "Whether the workspace is read only, and why", content: json(ReadOnlyState) },
    ...unauthenticated,
    ...forbidden,
  },
});

export function planRoutes(database: Database, billing: boolean) {
  return createRouter()
    .openapi(show, async (c) => {
      const { freeAccessUntil, ...plan } = await getWorkspacePlan(database, c.get("actor"), { billing });
      return c.json({ ...plan, freeAccessUntil: freeAccessUntil.toISOString() }, 200);
    })
    .openapi(showReadOnly, async (c) => c.json(await getReadOnlyState(database, c.get("actor")), 200));
}
