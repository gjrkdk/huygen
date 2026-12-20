import {
  and,
  clients,
  eq,
  importedRecords,
  imports,
  inArray,
  invoiceLines,
  invoices,
  inWorkspace,
  isNotNull,
  projectMemberRates,
  projectRates,
  projects,
  projectTasks,
  taskRates,
  tasks,
  timeEntries,
  type Database,
  type ImportedRecordKind,
  type Transaction,
} from "@huygen/db";
import { allowWhileReadOnly } from "../../identity/read-only-workspace";
import { recordAudit } from "../../audit/record-audit";
import type { Actor } from "../../identity/identity";
import { isUuid } from "../project";
import { ImportNotUndoable, ImportOnInvoice } from "./import-errors";
import { oneImportAtATime } from "./import-lock";
import { refuseUnlessAdmin } from "../../identity/admins-only";

async function lockedConfirmedImport(transaction: Transaction, actor: Actor, importId: string) {
  if (!isUuid(importId)) throw new ImportNotUndoable();
  const [confirmed] = await transaction
    .select({ id: imports.id, source: imports.source, tool: imports.tool })
    .from(imports)
    .where(
      and(eq(imports.workspaceId, actor.workspaceId), eq(imports.userId, actor.userId), eq(imports.id, importId), isNotNull(imports.confirmedAt)),
    )
    .for("update");
  if (!confirmed) throw new ImportNotUndoable();
  return confirmed;
}

async function createdRecordsOf(transaction: Transaction, workspaceId: string, importId: string) {
  const records = await transaction
    .select({ kind: importedRecords.kind, recordId: importedRecords.recordId })
    .from(importedRecords)
    .where(and(eq(importedRecords.workspaceId, workspaceId), eq(importedRecords.importId, importId)));
  const idsOf = (kind: ImportedRecordKind) => records.filter((record) => record.kind === kind).map(({ recordId }) => recordId);
  return { clients: idsOf("client"), projects: idsOf("project"), tasks: idsOf("task"), timeEntries: idsOf("time_entry") };
}

async function rejectIfOnAnInvoice(transaction: Transaction, workspaceId: string, timeEntryIds: string[]) {
  const entries = await transaction
    .select({ invoiceLineId: timeEntries.invoiceLineId })
    .from(timeEntries)
    .where(and(eq(timeEntries.workspaceId, workspaceId), inArray(timeEntries.id, timeEntryIds)))
    .for("update");
  if (entries.some(({ invoiceLineId }) => invoiceLineId !== null)) throw new ImportOnInvoice();
}

type CreatedRecords = Awaited<ReturnType<typeof createdRecordsOf>>;

async function lockCreatedRecords(transaction: Transaction, workspaceId: string, created: CreatedRecords) {
  await transaction.select({ id: clients.id }).from(clients).where(and(eq(clients.workspaceId, workspaceId), inArray(clients.id, created.clients))).for("update");
  await transaction.select({ id: projects.id }).from(projects).where(and(eq(projects.workspaceId, workspaceId), inArray(projects.id, created.projects))).for("update");
  await transaction.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.workspaceId, workspaceId), inArray(tasks.id, created.tasks))).for("update");
}

function withoutReferenced(ids: string[], references: { id: string | null }[]) {
  const referenced = new Set(references.map(({ id }) => id));
  return ids.filter((id) => !referenced.has(id));
}

async function removeTimeEntries(transaction: Transaction, workspaceId: string, ids: string[]) {
  const deleted = await transaction
    .delete(timeEntries)
    .where(and(eq(timeEntries.workspaceId, workspaceId), inArray(timeEntries.id, ids)))
    .returning({ id: timeEntries.id });
  return deleted.length;
}

async function unusedProjects(transaction: Transaction, workspaceId: string, ids: string[]) {
  return withoutReferenced(ids, [
    ...(await transaction
      .select({ id: timeEntries.projectId })
      .from(timeEntries)
      .where(and(eq(timeEntries.workspaceId, workspaceId), inArray(timeEntries.projectId, ids)))),
    ...(await transaction
      .select({ id: invoiceLines.projectId })
      .from(invoiceLines)
      .where(and(eq(invoiceLines.workspaceId, workspaceId), inArray(invoiceLines.projectId, ids)))),
  ]);
}

async function removeProjects(transaction: Transaction, workspaceId: string, ids: string[]) {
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

async function unusedTasks(transaction: Transaction, workspaceId: string, ids: string[]) {
  return withoutReferenced(ids, [
    ...(await transaction
      .select({ id: timeEntries.taskId })
      .from(timeEntries)
      .where(and(eq(timeEntries.workspaceId, workspaceId), inArray(timeEntries.taskId, ids)))),
    ...(await transaction
      .select({ id: invoiceLines.taskId })
      .from(invoiceLines)
      .where(and(eq(invoiceLines.workspaceId, workspaceId), inArray(invoiceLines.taskId, ids)))),
    ...(await transaction
      .select({ id: projectTasks.taskId })
      .from(projectTasks)
      .where(and(eq(projectTasks.workspaceId, workspaceId), inArray(projectTasks.taskId, ids)))),
  ]);
}

async function removeTasks(transaction: Transaction, workspaceId: string, ids: string[]) {
  await transaction.delete(taskRates).where(and(eq(taskRates.workspaceId, workspaceId), inArray(taskRates.taskId, ids)));
  const deleted = await transaction
    .delete(tasks)
    .where(and(eq(tasks.workspaceId, workspaceId), inArray(tasks.id, ids)))
    .returning({ id: tasks.id });
  return deleted.length;
}

async function unusedClients(transaction: Transaction, workspaceId: string, ids: string[]) {
  return withoutReferenced(ids, [
    ...(await transaction
      .select({ id: projects.clientId })
      .from(projects)
      .where(and(eq(projects.workspaceId, workspaceId), inArray(projects.clientId, ids)))),
    ...(await transaction
      .select({ id: invoices.clientId })
      .from(invoices)
      .where(and(eq(invoices.workspaceId, workspaceId), inArray(invoices.clientId, ids)))),
  ]);
}

async function removeClients(transaction: Transaction, workspaceId: string, ids: string[]) {
  const deleted = await transaction
    .delete(clients)
    .where(and(eq(clients.workspaceId, workspaceId), inArray(clients.id, ids)))
    .returning({ id: clients.id });
  return deleted.length;
}

export function undoImport(database: Database, actor: Actor, importId: string) {
  refuseUnlessAdmin(actor, "imports");
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    allowWhileReadOnly(transaction);
    const { workspaceId } = actor;
    await oneImportAtATime(transaction, workspaceId);
    const confirmed = await lockedConfirmedImport(transaction, actor, importId);
    const created = await createdRecordsOf(transaction, workspaceId, confirmed.id);
    await rejectIfOnAnInvoice(transaction, workspaceId, created.timeEntries);

    await lockCreatedRecords(transaction, workspaceId, created);

    const timeEntriesRemoved = await removeTimeEntries(transaction, workspaceId, created.timeEntries);
    const projectsRemoved = await removeProjects(transaction, workspaceId, await unusedProjects(transaction, workspaceId, created.projects));
    const tasksRemoved = await removeTasks(transaction, workspaceId, await unusedTasks(transaction, workspaceId, created.tasks));
    const clientsRemoved = await removeClients(transaction, workspaceId, await unusedClients(transaction, workspaceId, created.clients));
    await transaction.delete(imports).where(and(eq(imports.workspaceId, workspaceId), eq(imports.id, confirmed.id)));
    const counts = { clients: clientsRemoved, projects: projectsRemoved, tasks: tasksRemoved, timeEntries: timeEntriesRemoved };
    await recordAudit(transaction, actor, {
      action: "import.undone",
      subjectId: confirmed.id,
      before: null,
      after: { source: confirmed.source, tool: confirmed.tool, removed: counts },
    });
    return { id: confirmed.id, source: confirmed.source, tool: confirmed.tool, removed: counts };
  });
}
