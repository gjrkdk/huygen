import { and, eq, inWorkspace, projectTasks, tasks, timeEntries, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { isUuid } from "./project";
import { auditValuesOfTask, taskColumns, taskOf } from "./task";
import { TaskInUse } from "./task-in-use";
import { TaskNotFound } from "./task-not-found";

export async function deleteTask(database: Database, actor: Actor, taskId: string) {
  if (!isUuid(taskId)) throw new TaskNotFound();
  const ofTask = taskOf(actor.workspaceId, taskId);
  await inWorkspace(database, actor.workspaceId, async (transaction) => {
    const [before] = await transaction.select(taskColumns).from(tasks).where(ofTask).for("update");
    if (!before) throw new TaskNotFound();
    const [used] = await transaction
      .select({ id: timeEntries.id })
      .from(timeEntries)
      .where(and(eq(timeEntries.workspaceId, actor.workspaceId), eq(timeEntries.taskId, taskId)))
      .limit(1);
    if (used) throw new TaskInUse();
    await transaction
      .delete(projectTasks)
      .where(and(eq(projectTasks.workspaceId, actor.workspaceId), eq(projectTasks.taskId, taskId)));
    await transaction.delete(tasks).where(ofTask);
    await recordAudit(transaction, actor, {
      action: "task.deleted",
      subjectId: taskId,
      before: auditValuesOfTask(before),
      after: null,
    });
  });
}
