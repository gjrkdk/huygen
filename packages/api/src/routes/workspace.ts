import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { getWorkspace, type Database } from "@huygen/domain";
import type { ApiEnv } from "../env";
import { unauthenticated } from "../schemas";

const Workspace = z
  .object({
    id: z.uuid(),
    createdAt: z.iso.datetime().openapi({ example: "2026-12-03T21:30:00.000Z" }),
  })
  .openapi("Workspace");

const route = createRoute({
  method: "get",
  path: "/v1/workspace",
  summary: "Show the workspace of the current session",
  responses: {
    200: { description: "The workspace", content: { "application/json": { schema: Workspace } } },
    ...unauthenticated,
  },
});

export function workspaceRoutes(database: Database) {
  return new OpenAPIHono<ApiEnv>().openapi(route, async (c) => {
    const workspace = await getWorkspace(database, c.get("actor"));
    return c.json({ id: workspace.id, createdAt: workspace.createdAt.toISOString() }, 200);
  });
}
