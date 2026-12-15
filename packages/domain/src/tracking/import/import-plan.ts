import { and, clients, eq, importedRecords, projects, tasks, type ImportedRecordKind, type ImportSource, type Transaction } from "@huygen/db";
import { isCurrency, type Currency } from "../../currency";
import { newClientDefaultsIn } from "../../identity/workspace-settings";
import type { ImportData, ImportedClient, ImportedProject, ImportedTask, ImportedTimeEntry } from "./import-data";

export const importOutcomes = ["new", "matched", "imported_before"] as const;

export type Outcome = (typeof importOutcomes)[number];

interface Planned<Imported> {
  imported: Imported;
  outcome: Outcome;
  recordId: string | null;
}

export interface PlannedClient extends Planned<ImportedClient> {
  currency: Currency;
}

export interface PlannedProject extends Planned<ImportedProject> {
  client: PlannedClient;
}

export type PlannedTask = Planned<ImportedTask>;

export interface PlannedTimeEntry {
  imported: ImportedTimeEntry;
  outcome: "new" | "imported_before";
  project: PlannedProject;
  task: PlannedTask | null;
}

export interface ImportPlan {
  clients: PlannedClient[];
  projects: PlannedProject[];
  tasks: PlannedTask[];
  timeEntries: PlannedTimeEntry[];
}

export function sameName(a: string, b: string) {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

async function importedIdsOf(transaction: Transaction, workspaceId: string, source: ImportSource) {
  const rows = await transaction
    .select({ kind: importedRecords.kind, sourceId: importedRecords.sourceId, recordId: importedRecords.recordId })
    .from(importedRecords)
    .where(and(eq(importedRecords.workspaceId, workspaceId), eq(importedRecords.source, source)));
  const ids = new Map<ImportedRecordKind, Map<string, string>>();
  for (const { kind, sourceId, recordId } of rows) ids.set(kind, (ids.get(kind) ?? new Map()).set(sourceId, recordId));
  return (kind: ImportedRecordKind, sourceId: string) => ids.get(kind)?.get(sourceId);
}

function resolved<Existing extends { id: string; name: string }>(
  importedId: string | undefined,
  name: string,
  existing: Existing[],
): { outcome: Outcome; record: Existing | undefined } {
  if (importedId !== undefined) return { outcome: "imported_before", record: existing.find((record) => record.id === importedId) };
  const match = existing.find((record) => sameName(record.name, name));
  if (match) return { outcome: "matched", record: match };
  return { outcome: "new", record: undefined };
}

function isWritable({ outcome, recordId }: Planned<unknown>) {
  return outcome === "new" || recordId !== null;
}

export async function planImport(transaction: Transaction, workspaceId: string, source: ImportSource, data: ImportData): Promise<ImportPlan> {
  const importedId = await importedIdsOf(transaction, workspaceId, source);
  const existingClients = await transaction
    .select({ id: clients.id, name: clients.name, currency: clients.currency })
    .from(clients)
    .where(eq(clients.workspaceId, workspaceId))
    .for("share");
  const existingProjects = await transaction
    .select({ id: projects.id, name: projects.name, clientId: projects.clientId })
    .from(projects)
    .where(eq(projects.workspaceId, workspaceId));
  const existingTasks = await transaction.select({ id: tasks.id, name: tasks.name }).from(tasks).where(eq(tasks.workspaceId, workspaceId));
  const { currency: defaultCurrency } = await newClientDefaultsIn(transaction, workspaceId);

  const plannedClients = data.clients.map((imported): PlannedClient => {
    const { outcome, record } = resolved(importedId("client", imported.sourceId), imported.name, existingClients);
    const currency = record?.currency ?? (isCurrency(imported.currency) ? imported.currency : defaultCurrency);
    return { imported, outcome, recordId: record?.id ?? null, currency: currency as Currency };
  });

  const plannedProjects = data.projects.flatMap((imported): PlannedProject[] => {
    const client = plannedClients.find((planned) => planned.imported.sourceId === imported.clientSourceId);
    if (!client || !isWritable(client)) return [];
    const ofClient = existingProjects.filter((project) => project.clientId === client.recordId);
    const { outcome, record } = resolved(importedId("project", imported.sourceId), imported.name, ofClient);
    return [{ imported, outcome, recordId: record?.id ?? null, client }];
  });

  const plannedTasks = data.tasks.map((imported): PlannedTask => {
    const { outcome, record } = resolved(importedId("task", imported.sourceId), imported.name, existingTasks);
    return { imported, outcome, recordId: record?.id ?? null };
  });

  const plannedTimeEntries = data.timeEntries.flatMap((imported): PlannedTimeEntry[] => {
    const project = plannedProjects.find((planned) => planned.imported.sourceId === imported.projectSourceId);
    if (!project || !isWritable(project)) return [];
    const task = plannedTasks.find((planned) => planned.imported.sourceId === imported.taskSourceId && isWritable(planned)) ?? null;
    const outcome = importedId("time_entry", imported.sourceId) === undefined ? "new" : "imported_before";
    return [{ imported, outcome, project, task }];
  });

  return { clients: plannedClients, projects: plannedProjects, tasks: plannedTasks, timeEntries: plannedTimeEntries };
}

function countsOf(planned: { outcome: Outcome }[]) {
  return {
    new: planned.filter(({ outcome }) => outcome === "new").length,
    matched: planned.filter(({ outcome }) => outcome === "matched").length,
    importedBefore: planned.filter(({ outcome }) => outcome === "imported_before").length,
  };
}

export function countsOfPlan(plan: ImportPlan) {
  const timeEntries = countsOf(plan.timeEntries);
  return {
    clients: countsOf(plan.clients),
    projects: countsOf(plan.projects),
    tasks: countsOf(plan.tasks),
    timeEntries: { new: timeEntries.new, importedBefore: timeEntries.importedBefore },
  };
}

export type ImportCounts = ReturnType<typeof countsOfPlan>;
