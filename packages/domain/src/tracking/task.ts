import { and, asc, eq, tasks, type Transaction } from "@huygen/db";

export interface Task {
  id: string;
  name: string;
  billable: boolean;
}

export const taskColumns = { id: tasks.id, name: tasks.name, billable: tasks.billable };

export function auditValuesOfTask({ name, billable }: Task) {
  return { name, billable };
}

export function selectTasks(transaction: Transaction, workspaceId: string, taskId?: string): Promise<Task[]> {
  return transaction
    .select(taskColumns)
    .from(tasks)
    .where(and(eq(tasks.workspaceId, workspaceId), taskId === undefined ? undefined : eq(tasks.id, taskId)))
    .orderBy(asc(tasks.name), asc(tasks.createdAt));
}
