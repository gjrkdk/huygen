import { createRoute, z } from "@hono/zod-openapi";
import { getWorkspacePlan, type Database } from "@huygen/domain";
import { createRouter } from "../router";
import { Problem, forbidden, json, unauthenticated } from "../schemas";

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

export function planRoutes(database: Database, billing: boolean) {
  return createRouter().openapi(show, async (c) => {
    const { freeAccessUntil, ...plan } = await getWorkspacePlan(database, c.get("actor"), { billing });
    return c.json({ ...plan, freeAccessUntil: freeAccessUntil.toISOString() }, 200);
  });
}
