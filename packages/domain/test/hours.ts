import type { Database } from "@huygen/db";
import type { Actor } from "../src/identity/identity";
import { startTimer } from "../src/tracking/start-timer";
import { stopTimer } from "../src/tracking/stop-timer";

export async function hourWithTimes(database: Database, actor: Actor, hour: { projectId: string; taskId?: string; startsAt: string; endsAt: string }) {
  const { projectId, taskId, startsAt, endsAt } = hour;
  await startTimer(database, actor, { projectId, taskId, date: startsAt.slice(0, 10) }, new Date(startsAt));
  await stopTimer(database, actor, new Date(endsAt));
}
