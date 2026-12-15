import { createRoute, z } from "@hono/zod-openapi";
import { listConnectedApps, revokeConnectedApp, type ConnectedApp as StoredConnectedApp, type Database } from "@huygen/domain";
import { createRouter } from "../router";
import { AccessLevel, json, Problem, unauthenticated } from "../schemas";

const ConnectedApp = z
  .object({
    id: z.uuid(),
    name: z.string().openapi({ description: "The name the app registered with", example: "Claude" }),
    workspaceName: z.string().nullable().openapi({ description: "The workspace's company name; null when it has none yet" }),
    access: AccessLevel,
    connectedAt: z.iso.datetime().openapi({ example: "2026-12-15T09:30:00.000Z" }),
    lastUsedAt: z.iso.datetime().nullable().openapi({ description: "When the app last called Huygen; null when it has not yet" }),
  })
  .openapi("ConnectedApp");

const list = createRoute({
  method: "get",
  path: "/v1/connected-apps",
  summary: "List the apps the signed in user connected to the workspace",
  responses: {
    200: { description: "The connected apps, oldest connection first", content: json(z.object({ apps: z.array(ConnectedApp) })) },
    ...unauthenticated,
  },
});

const revoke = createRoute({
  method: "delete",
  path: "/v1/connected-apps/{id}",
  summary: "Revoke a connected app",
  description: "Ends the app's tokens at once: its next call is refused. To use it again, the user connects it anew.",
  request: { params: z.object({ id: z.string().openapi({ format: "uuid" }) }) },
  responses: {
    204: { description: "The app was revoked" },
    404: { description: "The user has no such app connected to the workspace", content: json(Problem) },
    ...unauthenticated,
  },
});

function representation(app: StoredConnectedApp) {
  return { ...app, connectedAt: app.connectedAt.toISOString(), lastUsedAt: app.lastUsedAt?.toISOString() ?? null };
}

export function connectedAppRoutes(database: Database) {
  return createRouter()
    .openapi(list, async (c) => c.json({ apps: (await listConnectedApps(database, c.get("actor"))).map(representation) }, 200))
    .openapi(revoke, async (c) => {
      await revokeConnectedApp(database, c.get("actor"), c.req.valid("param").id);
      return c.body(null, 204);
    });
}
