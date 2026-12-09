import { inWorkspace, tasks, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { isUuid } from "./project";
import { auditValuesOfTask, taskColumns, taskOf } from "./task";
import { TaskNotFound } from "./task-not-found";

export function archiveTask(database: Database, actor: Actor, taskId: string) {
  return setArchived(database, actor, taskId, true);
}

export function unarchiveTask(database: Database, actor: Actor, taskId: string) {
  return setArchived(database, actor, taskId, false);
}

async function setArchived(database: Database, actor: Actor, taskId: string, archived: boolean) {
  if (!isUuid(taskId)) throw new TaskNotFound();
  const ofTask = taskOf(actor.workspaceId, taskId);
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const [before] = await transaction.select(taskColumns).from(tasks).where(ofTask).for("update");
    if (!before) throw new TaskNotFound();
    const [after] = await transaction.update(tasks).set({ archived }).where(ofTask).returning(taskColumns);
    await recordAudit(transaction, actor, {
      action: archived ? "task.archived" : "task.unarchived",
      subjectId: taskId,
      before: auditValuesOfTask(before),
      after: auditValuesOfTask(after!),
    });
    return after!;
  });
}
