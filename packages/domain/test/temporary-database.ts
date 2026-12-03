import { migrate } from "@huygen/db/migrate";
import { startTemporaryPostgres } from "@huygen/db/postgres";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

export default async function setup(project: TestProject) {
  const postgres = await startTemporaryPostgres();
  await migrate(postgres.url);
  project.provide("databaseUrl", postgres.url);
  return () => postgres.stop();
}
