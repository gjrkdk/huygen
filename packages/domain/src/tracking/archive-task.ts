import { inWorkspace, tasks, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { isUuid } from "./project";
import { auditValuesOfTask, lockedTask, taskColumns, taskOf } from "./task";
import { TaskNotFound } from "./task-not-found";
import { requireAdmin } from "../identity/roles";

export function archiveTask(database: Database, actor: Actor, taskId: string) {
  return setArchived(database, actor, taskId, true);
}

export function unarchiveTask(database: Database, actor: Actor, taskId: string) {
  return setArchived(database, actor, taskId, false);
}

async function setArchived(database: Database, actor: Actor, taskId: string, archived: boolean) {
  requireAdmin(actor);
  if (!isUuid(taskId)) throw new TaskNotFound();
  const ofTask = taskOf(actor.workspaceId, taskId);
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const before = await lockedTask(transaction, actor.workspaceId, taskId);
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
