import { and, asc, eq, tasks, type Transaction } from "@huygen/db";

export interface Task {
  id: string;
  name: string;
  billable: boolean;
  archived: boolean;
}

export const taskColumns = { id: tasks.id, name: tasks.name, billable: tasks.billable, archived: tasks.archived };

export function auditValuesOfTask({ name, billable, archived }: Task) {
  return { name, billable, archived };
}

export function taskOf(workspaceId: string, taskId: string) {
  return and(eq(tasks.workspaceId, workspaceId), eq(tasks.id, taskId));
}

export const noTaskName = "A task needs a name.";

export function selectTasks(transaction: Transaction, workspaceId: string): Promise<Task[]> {
  return transaction
    .select(taskColumns)
    .from(tasks)
    .where(eq(tasks.workspaceId, workspaceId))
    .orderBy(asc(tasks.archived), asc(tasks.name), asc(tasks.createdAt));
}
