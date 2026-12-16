import { and, eq, inWorkspace, projectTasks, taskRates, tasks, timeEntries, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { refuseUnlessAdmin } from "../identity/admins-only";
import type { Actor } from "../identity/identity";
import { isUuid, moneyOf } from "./project";
import { auditValuesOfTask, lockedTask, taskOf } from "./task";
import { TaskInUse } from "./task-in-use";
import { TaskNotFound } from "./task-not-found";

export async function deleteTask(database: Database, actor: Actor, taskId: string) {
  refuseUnlessAdmin(actor, "tasks");
  if (!isUuid(taskId)) throw new TaskNotFound();
  const ofTask = taskOf(actor.workspaceId, taskId);
  await inWorkspace(database, actor.workspaceId, async (transaction) => {
    const before = await lockedTask(transaction, actor.workspaceId, taskId);
    const [used] = await transaction
      .select({ id: timeEntries.id })
      .from(timeEntries)
      .where(and(eq(timeEntries.workspaceId, actor.workspaceId), eq(timeEntries.taskId, taskId)))
      .limit(1);
    if (used) throw new TaskInUse();
    const deletedRates = await transaction
      .delete(taskRates)
      .where(and(eq(taskRates.workspaceId, actor.workspaceId), eq(taskRates.taskId, taskId)))
      .returning();
    await transaction
      .delete(projectTasks)
      .where(and(eq(projectTasks.workspaceId, actor.workspaceId), eq(projectTasks.taskId, taskId)));
    await transaction.delete(tasks).where(ofTask);
    await recordAudit(transaction, actor, {
      action: "task.deleted",
      subjectId: taskId,
      before: {
        ...auditValuesOfTask(before),
        taskRates: deletedRates
          .toSorted((a, b) => a.startsOn.localeCompare(b.startsOn))
          .map(({ projectId, startsOn, hourlyRateAmount, hourlyRateCurrency }) => ({
            projectId,
            startsOn,
            hourlyRate: moneyOf(hourlyRateAmount, hourlyRateCurrency),
          })),
      },
      after: null,
    });
  });
}
