import { inWorkspace, tasks, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { refuseUnlessAdmin } from "../identity/admins-only";
import type { Actor } from "../identity/identity";
import { rejectInvalid } from "../invalid-input";
import { auditValuesOfTask, noTaskName, taskColumns } from "./task";

export interface NewTask {
  name: string;
  billable: boolean;
}

export async function addTask(database: Database, actor: Actor, input: NewTask) {
  refuseUnlessAdmin(actor, "tasks");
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
