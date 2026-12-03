import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { getStatus, type Database } from "@huygen/domain";
import type { ApiEnv } from "../env";
import { unauthenticated } from "../schemas";

const Status = z
  .object({
    databaseAnsweredAt: z.iso.datetime().openapi({ example: "2026-12-03T21:30:00.000Z" }),
  })
  .openapi("Status");

const route = createRoute({
  method: "get",
  path: "/v1/status",
  summary: "Show that the API and its database are up",
  responses: {
    200: {
      description: "The API reached the database",
      content: { "application/json": { schema: Status } },
    },
    ...unauthenticated,
  },
});

export function statusRoutes(database: Database) {
  return new OpenAPIHono<ApiEnv>().openapi(route, async (c) => {
    const status = await getStatus(database);
    return c.json({ databaseAnsweredAt: status.databaseAnsweredAt.toISOString() }, 200);
  });
}
