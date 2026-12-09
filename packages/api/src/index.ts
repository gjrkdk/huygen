import { createDatabase, createIdentity } from "@huygen/domain";
import { errorResponse } from "./errors";
import { clientRoutes } from "./routes/clients";
import { identityRoutes } from "./routes/identity";
import { invoiceRoutes } from "./routes/invoices";
import { projectRoutes } from "./routes/projects";
import { statusRoutes } from "./routes/status";
import { taskRoutes } from "./routes/tasks";
import { timeEntryRoutes } from "./routes/time-entries";
import { timerRoutes } from "./routes/timer";
import { workspaceRoutes } from "./routes/workspace";
import { createRouter } from "./router";
import { registerInvalidInput } from "./schemas";
import { sessionGuard } from "./session-guard";

export interface ApiOptions {
  databaseUrl: string;
  authSecret?: string | undefined;
  baseUrl?: string | undefined;
}

export function createApi({ databaseUrl, authSecret, baseUrl }: ApiOptions) {
  const database = createDatabase(databaseUrl);
  const identity = createIdentity(database, { secret: authSecret, baseUrl });
  const api = createRouter();
  api.onError(errorResponse);
  registerInvalidInput(api.openAPIRegistry);
  api.use("/v1/*", sessionGuard(identity));
  return api
    .route("/", identityRoutes(identity))
    .route("/", clientRoutes(database))
    .route("/", projectRoutes(database))
    .route("/", taskRoutes(database))
    .route("/", timeEntryRoutes(database))
    .route("/", timerRoutes(database))
    .route("/", invoiceRoutes(database))
    .route("/", workspaceRoutes(database))
    .route("/", statusRoutes(database));
}

export type Api = ReturnType<typeof createApi>;
