import { randomUUID } from "node:crypto";
import {
  and,
  clients,
  eq,
  importedRecords,
  imports,
  inWorkspace,
  projectRates,
  projects,
  projectTasks,
  sql,
  taskRates,
  tasks,
  timeEntries,
  type Database,
  type ImportedRecordKind,
  type ImportSource,
  type Transaction,
} from "@huygen/db";
import { recordAudit } from "../../audit/record-audit";
import { setInvoiceNumbering, type InvoiceNumberingInput } from "../../billing/invoice-numbering";
import { InvalidInput, rejectInvalid } from "../../invalid-input";
import { todayInUtc } from "../../calendar-date";
import { sameNumberIn, type Currency } from "../../currency";
import type { Actor } from "../../identity/identity";
import { newClientDefaultsIn } from "../../identity/workspace-settings";
import { workspaceCountryOf } from "../client";
import { hourlyRateColumns } from "../project";
import { toolOf, type ImportData, type ImportedAmount } from "./import-data";
import { WorkspaceCountryMissing } from "./import-errors";
import { oneImportAtATime } from "./import-lock";
import { countsOfPlan, planImport, type Outcome, type PlannedClient, type PlannedProject, type PlannedTask } from "./import-plan";
import { numberingSuggestionOf, stagedImportOf, type StagedImport } from "./staged-import";
import { refuseUnlessAdmin } from "../../identity/admins-only";
import { noPlanLimits, refuseClientsBeyondTheFreePlan } from "../../identity/free-plan-limits";
import type { PlanQuery } from "../../identity/workspace-plan";

interface CreatedRecord {
  kind: ImportedRecordKind;
  recordId: string;
  sourceId: string;
}

function onlyNew<Planned extends { outcome: Outcome }>(planned: Planned[]) {
  return planned.filter(({ outcome }) => outcome === "new");
}

function rateIn(currency: Currency, { amount, currency: from }: ImportedAmount) {
  return hourlyRateColumns(sameNumberIn(amount, from, currency));
}

async function rememberCreatedRecords(
  transaction: Transaction,
  workspaceId: string,
  { importId, source }: { importId: string; source: ImportSource },
  records: CreatedRecord[],
) {
  if (records.length === 0) return;
  await transaction
    .insert(importedRecords)
    .values(records.map((record) => ({ workspaceId, importId, source, ...record })));
}

export interface ImportConfirmation {
  invoiceNumbering?: InvoiceNumberingInput | null | undefined;
}

const numberingLeftAlone = "This import suggests no invoice numbering, so the numbering is left alone. Import without setting it.";

async function setNumberingAfterImport(transaction: Transaction, actor: Actor, staged: StagedImport, invoiceNumbering: InvoiceNumberingInput) {
  if (!(await numberingSuggestionOf(transaction, actor, staged.data))) {
    throw new InvalidInput<keyof ImportConfirmation>({ invoiceNumbering: numberingLeftAlone });
  }
  await setInvoiceNumbering(transaction, actor, invoiceNumbering, todayInUtc());
}

function rejectMissingChoices({ dateOrderChoice, people, person }: ImportData) {
  rejectInvalid<"dateOrder" | "person">({
    dateOrder: dateOrderChoice && dateOrderChoice.chosen === null ? "Choose how the file writes its dates." : undefined,
    person: (people?.length ?? 0) > 1 && !person ? "Choose which person in the file you are." : undefined,
  });
}

export function confirmImport(
  database: Database,
  actor: Actor,
  importId: string,
  { invoiceNumbering }: ImportConfirmation = {},
  workspacePlan: PlanQuery = noPlanLimits,
) {
  refuseUnlessAdmin(actor, "imports");
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const { workspaceId } = actor;
    await oneImportAtATime(transaction, workspaceId);
    const staged = await stagedImportOf(transaction, actor, importId);
    rejectMissingChoices(staged.data);
    const tool = toolOf(staged.source, staged.data);
    if (invoiceNumbering) await setNumberingAfterImport(transaction, actor, staged, invoiceNumbering);
    const country = await workspaceCountryOf(transaction, workspaceId);
    if (!country) throw new WorkspaceCountryMissing();
    const plan = await planImport(transaction, workspaceId, staged.source, staged.data);
    const counts = countsOfPlan(plan);
    const { language } = await newClientDefaultsIn(transaction, workspaceId);
    const created = {
      clients: onlyNew(plan.clients),
      projects: onlyNew(plan.projects),
      tasks: onlyNew(plan.tasks),
      timeEntries: plan.timeEntries.filter((entry) => entry.outcome === "new"),
    };
    await refuseClientsBeyondTheFreePlan(transaction, actor, created.clients.length, workspacePlan);
    const idOf = new Map<PlannedClient | PlannedProject | PlannedTask, string>();
    for (const planned of [...plan.clients, ...plan.projects, ...plan.tasks]) if (planned.recordId) idOf.set(planned, planned.recordId);

    for (const client of created.clients) {
      const [added] = await transaction
        .insert(clients)
        .values({ workspaceId, name: client.imported.name.trim(), street: "", postalCode: "", city: "", country, language, currency: client.currency })
        .returning({ id: clients.id });
      idOf.set(client, added!.id);
    }

    const startOf = new Map<PlannedProject, string>();
    for (const project of created.projects) {
      const [added] = await transaction
        .insert(projects)
        .values({ workspaceId, clientId: idOf.get(project.client)!, name: project.imported.name.trim() })
        .returning({ id: projects.id });
      idOf.set(project, added!.id);
      const firstDate = created.timeEntries
        .filter((entry) => entry.project === project)
        .map((entry) => entry.imported.date)
        .toSorted()[0];
      const currency = project.client.currency;
      startOf.set(project, firstDate ?? todayInUtc());
      await transaction.insert(projectRates).values({
        workspaceId,
        projectId: added!.id,
        startsOn: startOf.get(project)!,
        ...rateIn(currency, project.hourlyRate ?? { amount: 0, currency }),
      });
    }

    for (const task of created.tasks) {
      const [added] = await transaction
        .insert(tasks)
        .values({ workspaceId, name: task.name.trim(), billable: task.imported.billable })
        .returning({ id: tasks.id });
      idOf.set(task, added!.id);
    }

    const tasksOnProjects = new Map<string, { workspaceId: string; projectId: string; taskId: string }>();
    const linkTask = (project: PlannedProject, task: PlannedTask) => {
      const pair = { workspaceId, projectId: idOf.get(project)!, taskId: idOf.get(task)! };
      tasksOnProjects.set(`${pair.projectId} ${pair.taskId}`, pair);
    };
    for (const project of created.projects) for (const { task } of project.tasks) linkTask(project, task);
    for (const { project, task } of created.timeEntries) if (task && project.outcome === "new") linkTask(project, task);
    if (tasksOnProjects.size > 0) await transaction.insert(projectTasks).values([...tasksOnProjects.values()]).onConflictDoNothing();

    const ratesOfTasks = created.projects.flatMap((project) =>
      project.tasks.flatMap(({ task, hourlyRate }) =>
        hourlyRate === null
          ? []
          : [{ workspaceId, projectId: idOf.get(project)!, taskId: idOf.get(task)!, startsOn: startOf.get(project)!, ...rateIn(project.client.currency, hourlyRate) }],
      ),
    );
    if (ratesOfTasks.length > 0) await transaction.insert(taskRates).values(ratesOfTasks).onConflictDoNothing();

    const entryIds = created.timeEntries.map(() => randomUUID());
    if (created.timeEntries.length > 0) {
      await transaction.insert(timeEntries).values(
        created.timeEntries.map(({ imported, project, task, hourlyRate }, index) => ({
          workspaceId,
          id: entryIds[index]!,
          userId: actor.userId,
          projectId: idOf.get(project)!,
          taskId: task ? idOf.get(task)! : null,
          date: imported.date,
          durationMinutes: imported.minutes,
          note: imported.note?.trim() || null,
          ...rateIn(project.client.currency, hourlyRate),
          source: "import" as const,
          sourceApp: tool,
          invoicedElsewhereIn: imported.invoiced ? tool : null,
          invoicedElsewhereNumber: imported.invoiced?.number ?? null,
        })),
      );
    }

    await rememberCreatedRecords(transaction, workspaceId, { importId: staged.id, source: staged.source }, [
      ...created.clients.map((client) => ({ kind: "client" as const, recordId: idOf.get(client)!, sourceId: client.imported.sourceId })),
      ...created.projects.map((project) => ({ kind: "project" as const, recordId: idOf.get(project)!, sourceId: project.imported.sourceId })),
      ...created.tasks.map((task) => ({ kind: "task" as const, recordId: idOf.get(task)!, sourceId: task.imported.sourceId })),
      ...created.timeEntries.map((entry, index) => ({ kind: "time_entry" as const, recordId: entryIds[index]!, sourceId: entry.imported.sourceId })),
    ]);

    await transaction
      .update(imports)
      .set({ stagedData: null, confirmedAt: sql`now()`, counts })
      .where(and(eq(imports.workspaceId, workspaceId), eq(imports.id, staged.id)));
    await recordAudit(transaction, actor, {
      action: "import.confirmed",
      subjectId: staged.id,
      before: null,
      after: { source: staged.source, tool, counts },
    });
    return { id: staged.id, source: staged.source, counts };
  });
}
