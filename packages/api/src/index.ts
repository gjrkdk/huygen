import { OpenAPIHono } from "@hono/zod-openapi";
import { createDatabase, createIdentity } from "@huygen/domain";
import type { ApiEnv } from "./env";
import { errorResponse } from "./errors";
import { clientRoutes } from "./routes/clients";
import { identityRoutes } from "./routes/identity";
import { projectRoutes } from "./routes/projects";
import { statusRoutes } from "./routes/status";
import { workspaceRoutes } from "./routes/workspace";
import { sessionGuard } from "./session-guard";

export interface ApiOptions {
  databaseUrl: string;
  authSecret?: string | undefined;
  baseUrl?: string | undefined;
}

export function createApi({ databaseUrl, authSecret, baseUrl }: ApiOptions) {
  const database = createDatabase(databaseUrl);
  const identity = createIdentity(database, { secret: authSecret, baseUrl });
  const api = new OpenAPIHono<ApiEnv>();
  api.onError(errorResponse);
  api.use("/v1/*", sessionGuard(identity));
  return api
    .route("/", identityRoutes(identity))
    .route("/", clientRoutes(database))
    .route("/", projectRoutes(database))
    .route("/", workspaceRoutes(database))
    .route("/", statusRoutes(database));
}

export type Api = ReturnType<typeof createApi>;
