import { migrate } from "./migrate";

const requiredVariables = ["BETTER_AUTH_SECRET", "DATABASE_URL"] as const;

export async function prepareToServe(environment: Record<string, string | undefined>) {
  const missing = requiredVariables.filter((name) => !environment[name]?.trim());
  if (missing.length > 0) {
    throw new Error(`${missing.join(" and ")} ${missing.length === 1 ? "is" : "are"} not set.`);
  }
  try {
    await migrate(environment.DATABASE_URL as string);
  } catch (error) {
    throw new Error(`The database could not be brought up to date: ${reasonOf(error as Error)}`, { cause: error });
  }
}

function reasonOf(error: Error): string {
  return error.cause instanceof Error ? reasonOf(error.cause) : error.message;
}
