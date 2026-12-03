import { OpenAPIHono } from "@hono/zod-openapi";
import { createDatabase } from "@huygen/domain";
import { statusRoutes } from "./routes/status";

export interface ApiOptions {
  databaseUrl: string;
}

export function createApi({ databaseUrl }: ApiOptions) {
  const database = createDatabase(databaseUrl);
  return new OpenAPIHono().route("/", statusRoutes(database));
}

export type Api = ReturnType<typeof createApi>;
