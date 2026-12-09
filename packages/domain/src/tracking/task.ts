import { asc, eq, tasks, type Transaction } from "@huygen/db";

export interface Task {
  id: string;
  name: string;
  billable: boolean;
}

export const taskColumns = { id: tasks.id, name: tasks.name, billable: tasks.billable };

export function auditValuesOfTask({ name, billable }: Task) {
  return { name, billable };
}

export const noTaskName = "A task needs a name.";

export function selectTasks(transaction: Transaction, workspaceId: string): Promise<Task[]> {
  return transaction
    .select(taskColumns)
    .from(tasks)
    .where(eq(tasks.workspaceId, workspaceId))
    .orderBy(asc(tasks.name), asc(tasks.createdAt));
}
