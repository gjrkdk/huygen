import { and, eq, inWorkspace, tasks, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { rejectInvalid } from "../invalid-input";
import { isUuid } from "./project";
import { auditValuesOfTask, noTaskName, taskColumns } from "./task";
import { TaskNotFound } from "./task-not-found";

export interface TaskChange {
  name?: string | undefined;
  billable?: boolean | undefined;
}

export async function changeTask(database: Database, actor: Actor, taskId: string, input: TaskChange) {
  const name = input.name?.trim();
  rejectInvalid<keyof TaskChange>({ name: name === "" ? noTaskName : undefined });
  if (!isUuid(taskId)) throw new TaskNotFound();
  const ofTask = and(eq(tasks.workspaceId, actor.workspaceId), eq(tasks.id, taskId));
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const [before] = await transaction.select(taskColumns).from(tasks).where(ofTask).for("update");
    if (!before) throw new TaskNotFound();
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
