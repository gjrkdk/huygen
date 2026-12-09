import { and, eq, isNull, sql, timeEntries, type Transaction } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { elapsedMinutes, withinADay } from "./duration";
import { auditValuesOf } from "./time-entry";

export function runningEntryOf(actor: Actor) {
  return and(
    eq(timeEntries.workspaceId, actor.workspaceId),
    eq(timeEntries.userId, actor.userId),
    isNull(timeEntries.durationMinutes),
  );
}

export async function waitForOtherTimerActionsOfMember(transaction: Transaction, actor: Actor) {
  await transaction.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`timer:${actor.workspaceId}:${actor.userId}`}, 0))`,
  );
}

function endAfterStart(startsAt: Date, stoppedAt: Date) {
  return stoppedAt > startsAt ? stoppedAt : new Date(startsAt.getTime() + 1);
}

export async function stopRunningTimer(transaction: Transaction, actor: Actor, stoppedAt: Date) {
  const [running] = await transaction.select().from(timeEntries).where(runningEntryOf(actor)).for("update");
  if (!running) return undefined;
  const endsAt = endAfterStart(running.startsAt!, stoppedAt);
  const [stopped] = await transaction
    .update(timeEntries)
    .set({
      durationMinutes: withinADay(running.minutesBeforeRun + elapsedMinutes(running.startsAt!, endsAt)),
      minutesBeforeRun: 0,
      endsAt,
    })
    .where(and(eq(timeEntries.workspaceId, actor.workspaceId), eq(timeEntries.id, running.id)))
    .returning();
  await recordAudit(transaction, actor, {
    action: "time_entry.timer_stopped",
    subjectId: running.id,
    before: auditValuesOf(running),
    after: auditValuesOf(stopped!),
  });
  return stopped!;
}
