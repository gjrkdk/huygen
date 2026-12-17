import { migrate } from "@huygen/db/migrate";
import { startTemporaryPostgres, type RunningPostgres } from "@huygen/db/postgres";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

export async function startEmptyDatabase(): Promise<RunningPostgres> {
  const postgres = await startTemporaryPostgres();
  await migrate(postgres.url);
  return postgres;
}

export default async function setup(project: TestProject) {
  const postgres = await startEmptyDatabase();
  project.provide("databaseUrl", postgres.url);
  return () => postgres.stop();
}
