import { and, clients, eq, importedRecords, projects, tasks, type ImportedRecordKind, type ImportSource, type Transaction } from "@huygen/db";
import { isCurrency, type Currency } from "../../currency";
import { newClientDefaultsIn } from "../../identity/workspace-settings";
import type { ImportData, ImportedAmount, ImportedClient, ImportedProject, ImportedTask, ImportedTimeEntry } from "./import-data";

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

export interface PlannedTask extends Planned<ImportedTask> {
  name: string;
}

export type ProjectWarning = "fixed_fee" | "without_rate";

export interface PlannedProject extends Planned<ImportedProject> {
  client: PlannedClient;
  hourlyRate: ImportedAmount | null;
  warning: ProjectWarning | null;
  tasks: { task: PlannedTask; hourlyRate: ImportedAmount | null }[];
}

export interface PlannedTimeEntry {
  imported: ImportedTimeEntry;
  outcome: "new" | "imported_before";
  project: PlannedProject;
  task: PlannedTask | null;
  hourlyRate: ImportedAmount;
}

export interface ImportPlan {
  person: string | null;
  clients: PlannedClient[];
  projects: PlannedProject[];
  tasks: PlannedTask[];
  timeEntries: PlannedTimeEntry[];
  runningTimers: { project: PlannedProject }[];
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

function canBeReferenced({ outcome, recordId }: Planned<unknown>) {
  return outcome === "new" || recordId !== null;
}

function belongsTo(person: string | null) {
  return ({ personSourceId }: { personSourceId?: string }) => person === null || personSourceId === undefined || personSourceId === person;
}

function taskName(imported: ImportedTask, existing: { name: string; billable: boolean }[]) {
  const holders = existing.filter((task) => sameName(task.name, imported.name));
  const onlyOtherSideHoldsName = holders.length > 0 && holders.every((task) => task.billable !== imported.billable);
  return onlyOtherSideHoldsName ? `${imported.name} (${imported.billable ? "billable" : "non-billable"})` : imported.name;
}

function rateUnless<Rate extends ImportedAmount | null>(warning: ProjectWarning | null, hourlyRate: Rate) {
  return warning === null ? hourlyRate : null;
}

function rateOf(imported: ImportedProject, person: string | null) {
  if (!imported.hourlyRateByPerson) return imported.hourlyRate;
  return (person === null ? undefined : imported.hourlyRateByPerson[person]) ?? null;
}

function warningOf(imported: ImportedProject, hourlyRate: ImportedAmount | null): ProjectWarning | null {
  if (imported.billing === "fixed_fee") return "fixed_fee";
  if (imported.billing === "without_rate") return "without_rate";
  if (imported.hourlyRateByPerson && hourlyRate === null) return "without_rate";
  return null;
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
  const existingTasks = await transaction
    .select({ id: tasks.id, name: tasks.name, billable: tasks.billable })
    .from(tasks)
    .where(eq(tasks.workspaceId, workspaceId));
  const { currency: defaultCurrency } = await newClientDefaultsIn(transaction, workspaceId);
  const person = data.person ?? null;

  const plannedClients = data.clients.map((imported): PlannedClient => {
    const { outcome, record } = resolved(importedId("client", imported.sourceId), imported.name, existingClients);
    const currency = record?.currency ?? (isCurrency(imported.currency) ? imported.currency : defaultCurrency);
    return { imported, outcome, recordId: record?.id ?? null, currency: currency as Currency };
  });

  const plannedTasks = data.tasks.map((imported): PlannedTask => {
    const name = taskName(imported, existingTasks);
    const importedBefore = importedId("task", imported.sourceId);
    const sameSide = existingTasks.filter((task) => task.billable === imported.billable);
    const { outcome, record } = resolved(importedBefore, name, importedBefore === undefined ? sameSide : existingTasks);
    return { imported, outcome, recordId: record?.id ?? null, name };
  });
  const referencedTask = (sourceId: string | null) =>
    plannedTasks.find((planned) => planned.imported.sourceId === sourceId && canBeReferenced(planned)) ?? null;

  const plannedProjects = data.projects.flatMap((imported): PlannedProject[] => {
    const client = plannedClients.find((planned) => planned.imported.sourceId === imported.clientSourceId);
    if (!client) return [];
    const ofClient = existingProjects.filter((project) => project.clientId === client.recordId);
    const { outcome, record } = resolved(importedId("project", imported.sourceId), imported.name, ofClient);
    const hourlyRate = rateOf(imported, person);
    const warning = warningOf(imported, hourlyRate);
    const tasks = (imported.tasks ?? []).flatMap(({ taskSourceId, hourlyRate: taskRate }) => {
      const task = referencedTask(taskSourceId);
      return task ? [{ task, hourlyRate: rateUnless(warning, taskRate) }] : [];
    });
    return [{ imported, outcome, recordId: record?.id ?? null, client, hourlyRate: rateUnless(warning, hourlyRate), warning, tasks }];
  });
  const projectOf = (sourceId: string) => plannedProjects.find((planned) => planned.imported.sourceId === sourceId);

  const plannedTimeEntries = data.timeEntries.filter(belongsTo(person)).flatMap((imported): PlannedTimeEntry[] => {
    const project = projectOf(imported.projectSourceId);
    if (!project) return [];
    const task = referencedTask(imported.taskSourceId);
    const outcome = importedId("time_entry", imported.sourceId) === undefined ? "new" : "imported_before";
    const hourlyRate = rateUnless(project.warning, imported.hourlyRate) ?? { amount: 0, currency: imported.hourlyRate.currency };
    return [{ imported, outcome, project, task, hourlyRate }];
  });

  const runningTimers = (data.runningTimers ?? []).filter(belongsTo(person)).flatMap((timer) => {
    const project = projectOf(timer.projectSourceId);
    return project ? [{ project }] : [];
  });

  return { person, clients: plannedClients, projects: plannedProjects, tasks: plannedTasks, timeEntries: plannedTimeEntries, runningTimers };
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
