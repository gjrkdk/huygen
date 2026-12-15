import { randomUUID } from "node:crypto";
import {
  clients,
  eq,
  and,
  importedRecords,
  imports,
  inWorkspace,
  projectRates,
  projects,
  projectTasks,
  sql,
  tasks,
  timeEntries,
  type Database,
  type ImportedRecordKind,
  type ImportSource,
  type Transaction,
} from "@huygen/db";
import { recordAudit } from "../../audit/record-audit";
import { todayInUtc } from "../../calendar-date";
import type { Actor } from "../../identity/identity";
import { newClientDefaultsIn } from "../../identity/workspace-settings";
import { workspaceCountryOf } from "../client";
import { countsOfPlan, planImport, type PlannedClient, type PlannedProject, type PlannedTask } from "./import-plan";
import { stagedImportOf } from "./staged-import";

const sourceNames: Record<ImportSource, string> = { harvest: "Harvest" };

interface Remembered {
  importId: string;
  source: ImportSource;
  kind: ImportedRecordKind;
  recordId: string;
  sourceId: string;
}

async function remember(transaction: Transaction, workspaceId: string, records: Remembered[]) {
  if (records.length === 0) return;
  await transaction
    .insert(importedRecords)
    .values(records.map((record) => ({ workspaceId, ...record })))
    .onConflictDoUpdate({
      target: [importedRecords.workspaceId, importedRecords.source, importedRecords.kind, importedRecords.sourceId],
      set: { recordId: sql`excluded.record_id`, importId: sql`excluded.import_id` },
    });
}

export function confirmImport(database: Database, actor: Actor, importId: string) {
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const { workspaceId } = actor;
    const staged = await stagedImportOf(transaction, actor, importId);
    const plan = await planImport(transaction, workspaceId, staged.source, staged.data);
    const counts = countsOfPlan(plan);
    const country = (await workspaceCountryOf(transaction, workspaceId))!;
    const { language } = await newClientDefaultsIn(transaction, workspaceId);
    const remembered = (kind: ImportedRecordKind, recordId: string, sourceId: string): Remembered => ({
      importId: staged.id,
      source: staged.source,
      kind,
      recordId,
      sourceId,
    });
    const idOf = new Map<PlannedClient | PlannedProject | PlannedTask, string>();
    for (const planned of [...plan.clients, ...plan.projects, ...plan.tasks]) if (planned.recordId) idOf.set(planned, planned.recordId);
    const newEntries = plan.timeEntries.filter((entry) => entry.outcome === "new");

    for (const client of plan.clients.filter(({ outcome }) => outcome === "new")) {
      const [added] = await transaction
        .insert(clients)
        .values({
          workspaceId,
          name: client.imported.name.trim(),
          street: "",
          postalCode: "",
          city: "",
          country,
          language,
          currency: client.currency,
        })
        .returning({ id: clients.id });
      idOf.set(client, added!.id);
    }

    for (const project of plan.projects.filter(({ outcome }) => outcome === "new")) {
      const [added] = await transaction
        .insert(projects)
        .values({ workspaceId, clientId: idOf.get(project.client)!, name: project.imported.name.trim() })
        .returning({ id: projects.id });
      idOf.set(project, added!.id);
      const firstDate = newEntries
        .filter((entry) => entry.project === project)
        .map((entry) => entry.imported.date)
        .toSorted()[0];
      await transaction.insert(projectRates).values({
        workspaceId,
        projectId: added!.id,
        startsOn: firstDate ?? todayInUtc(),
        hourlyRateAmount: project.imported.hourlyRate ?? 0,
        hourlyRateCurrency: project.client.currency,
      });
    }

    for (const task of plan.tasks.filter(({ outcome }) => outcome === "new")) {
      const [added] = await transaction
        .insert(tasks)
        .values({ workspaceId, name: task.imported.name.trim(), billable: task.imported.billable })
        .returning({ id: tasks.id });
      idOf.set(task, added!.id);
    }

    const projectTaskPairs = new Set(
      newEntries.flatMap(({ project, task }) => (task ? [`${idOf.get(project)}|${idOf.get(task)}`] : [])),
    );
    if (projectTaskPairs.size > 0) {
      await transaction
        .insert(projectTasks)
        .values([...projectTaskPairs].map((pair) => ({ workspaceId, projectId: pair.split("|")[0]!, taskId: pair.split("|")[1]! })))
        .onConflictDoNothing();
    }

    const entryIds = newEntries.map(() => randomUUID());
    if (newEntries.length > 0) {
      await transaction.insert(timeEntries).values(
        newEntries.map(({ imported, project, task }, index) => ({
          workspaceId,
          id: entryIds[index]!,
          userId: actor.userId,
          projectId: idOf.get(project)!,
          taskId: task ? idOf.get(task)! : null,
          date: imported.date,
          durationMinutes: imported.minutes,
          note: imported.note?.trim() || null,
          hourlyRateAmount: imported.hourlyRate,
          hourlyRateCurrency: project.client.currency,
          source: "import" as const,
          sourceApp: sourceNames[staged.source],
        })),
      );
    }

    await remember(transaction, workspaceId, [
      ...plan.clients.filter(({ outcome }) => outcome === "new").map((client) => remembered("client", idOf.get(client)!, client.imported.sourceId)),
      ...plan.projects.filter(({ outcome }) => outcome === "new").map((project) => remembered("project", idOf.get(project)!, project.imported.sourceId)),
      ...plan.tasks.filter(({ outcome }) => outcome === "new").map((task) => remembered("task", idOf.get(task)!, task.imported.sourceId)),
      ...newEntries.map((entry, index) => remembered("time_entry", entryIds[index]!, entry.imported.sourceId)),
    ]);

    await transaction
      .update(imports)
      .set({ stagedData: null, confirmedAt: sql`now()`, counts })
      .where(and(eq(imports.workspaceId, workspaceId), eq(imports.id, staged.id)));
    await recordAudit(transaction, actor, {
      action: "import.confirmed",
      subjectId: staged.id,
      before: null,
      after: { source: staged.source, counts },
    });
    return { id: staged.id, source: staged.source, counts };
  });
}
