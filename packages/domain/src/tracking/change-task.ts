import { inWorkspace, tasks, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { refuseUnlessAdmin } from "../identity/admins-only";
import type { Actor } from "../identity/identity";
import { rejectInvalid } from "../invalid-input";
import { isUuid } from "./project";
import { auditValuesOfTask, lockedTask, noTaskName, taskColumns, taskOf } from "./task";
import { TaskNotFound } from "./task-not-found";

export interface TaskChange {
  name?: string | undefined;
  billable?: boolean | undefined;
}

export async function changeTask(database: Database, actor: Actor, taskId: string, input: TaskChange) {
  refuseUnlessAdmin(actor, "tasks");
  const name = input.name?.trim();
  rejectInvalid<keyof TaskChange>({ name: name === "" ? noTaskName : undefined });
  if (!isUuid(taskId)) throw new TaskNotFound();
  const ofTask = taskOf(actor.workspaceId, taskId);
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const before = await lockedTask(transaction, actor.workspaceId, taskId);
    const [after] = await transaction
      .update(tasks)
      .set({ name: name ?? before.name, billable: input.billable ?? before.billable })
      .where(ofTask)
      .returning(taskColumns);
    await recordAudit(transaction, actor, {
      action: "task.changed",
      subjectId: taskId,
      before: auditValuesOfTask(before),
      after: auditValuesOfTask(after!),
    });
    return after!;
  });
}
