import type { Database } from "@huygen/db";
import { sql } from "drizzle-orm";

export async function getStatus(database: Database) {
  const [row] = await database.execute<{ now: string }>(sql`select now() as now`);
  return { databaseAnsweredAt: new Date(row!.now) };
}
