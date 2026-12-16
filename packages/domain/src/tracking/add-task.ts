import { inWorkspace, tasks, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { rejectInvalid } from "../invalid-input";
import { auditValuesOfTask, noTaskName, taskColumns } from "./task";
import { requireAdmin } from "../identity/roles";

export interface NewTask {
  name: string;
  billable: boolean;
}

export async function addTask(database: Database, actor: Actor, input: NewTask) {
  requireAdmin(actor);
  const name = input.name.trim();
  rejectInvalid<keyof NewTask>({ name: name ? undefined : noTaskName });
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const [added] = await transaction
      .insert(tasks)
      .values({ workspaceId: actor.workspaceId, name, billable: input.billable })
      .returning(taskColumns);
    await recordAudit(transaction, actor, {
      action: "task.added",
      subjectId: added!.id,
      before: null,
      after: auditValuesOfTask(added!),
    });
    return added!;
  });
}
