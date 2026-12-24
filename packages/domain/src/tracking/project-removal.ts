import {
  and,
  eq,
  inArray,
  invoiceLines,
  projectMemberRates,
  projectRates,
  projects,
  projectTasks,
  taskRates,
  timeEntries,
  type Transaction,
} from "@huygen/db";

export async function projectsInUse(transaction: Transaction, workspaceId: string, ids: string[]) {
  const withTime = await transaction
    .selectDistinct({ id: timeEntries.projectId })
    .from(timeEntries)
    .where(and(eq(timeEntries.workspaceId, workspaceId), inArray(timeEntries.projectId, ids)));
  const onInvoices = await transaction
    .selectDistinct({ id: invoiceLines.projectId })
    .from(invoiceLines)
    .where(and(eq(invoiceLines.workspaceId, workspaceId), inArray(invoiceLines.projectId, ids)));
  return { withTime, onInvoices };
}

export async function removeProjects(transaction: Transaction, workspaceId: string, ids: string[]) {
  await transaction.delete(taskRates).where(and(eq(taskRates.workspaceId, workspaceId), inArray(taskRates.projectId, ids)));
  await transaction.delete(projectTasks).where(and(eq(projectTasks.workspaceId, workspaceId), inArray(projectTasks.projectId, ids)));
  await transaction.delete(projectRates).where(and(eq(projectRates.workspaceId, workspaceId), inArray(projectRates.projectId, ids)));
  await transaction
    .delete(projectMemberRates)
    .where(and(eq(projectMemberRates.workspaceId, workspaceId), inArray(projectMemberRates.projectId, ids)));
  const deleted = await transaction
    .delete(projects)
    .where(and(eq(projects.workspaceId, workspaceId), inArray(projects.id, ids)))
    .returning({ id: projects.id });
  return deleted.length;
}
