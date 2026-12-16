import { and, eq, imports, isNull, lt, sql, type ImportSource, type Transaction } from "@huygen/db";
import type { Actor } from "../../identity/identity";
import { roleAllows } from "../../identity/roles";
import { invoiceNumberingIsDefault, numberingAfter } from "../../billing/invoice-numbering";
import { workspaceHasFinalisedInvoices } from "../../billing/invoice-store";
import { isUuid, moneyOf } from "../project";
import { csvImportData, type StagedCsv } from "./csv/csv-source";
import { toolOf, type ImportData } from "./import-data";
import { ImportNotFound } from "./import-errors";
import { countsOfPlan, planImport, type ImportPlan, type PlannedProject } from "./import-plan";

const keptForHours = 24;
const keptFor = sql`make_interval(hours => ${keptForHours})`;
const keptForMilliseconds = keptForHours * 60 * 60 * 1000;

export type StoredImport = ImportData | StagedCsv;

export interface StagedImport {
  id: string;
  source: ImportSource;
  stagedAt: Date;
  stored: StoredImport;
  data: ImportData;
}

export function stagedImport(staged: { id: string; source: ImportSource; stagedAt: Date }, stored: StoredImport): StagedImport {
  const data = staged.source === "csv" ? csvImportData(stored as StagedCsv) : (stored as ImportData);
  return { ...staged, stored, data };
}

export async function discardExpiredImports(transaction: Transaction, workspaceId: string) {
  await transaction
    .delete(imports)
    .where(and(eq(imports.workspaceId, workspaceId), isNull(imports.confirmedAt), lt(imports.stagedAt, sql`now() - ${keptFor}`)));
}

export async function stagedImportOf(transaction: Transaction, actor: Actor, importId: string): Promise<StagedImport> {
  if (!isUuid(importId)) throw new ImportNotFound();
  await discardExpiredImports(transaction, actor.workspaceId);
  const [staged] = await transaction
    .select({ id: imports.id, source: imports.source, stagedAt: imports.stagedAt, stored: imports.stagedData })
    .from(imports)
    .where(
      and(
        eq(imports.workspaceId, actor.workspaceId),
        eq(imports.userId, actor.userId),
        eq(imports.id, importId),
        isNull(imports.confirmedAt),
      ),
    )
    .for("update");
  if (!staged) throw new ImportNotFound();
  const { stored, ...rest } = staged;
  return stagedImport(rest, stored as StoredImport);
}

function namedOutcomes(plan: ImportPlan) {
  return {
    clients: plan.clients.map(({ imported, outcome }) => ({ name: imported.name, outcome })),
    projects: plan.projects.map(({ imported, outcome, client }) => ({ name: imported.name, clientName: client.imported.name, outcome })),
    tasks: plan.tasks.map(({ name, outcome }) => ({ name, outcome })),
  };
}

export const importWarnings = ["fixed_fee", "without_rate", "running_timer"] as const;

export type ImportWarning = (typeof importWarnings)[number];

function warningOn(kind: ImportWarning, project: PlannedProject) {
  return { kind, projectName: project.imported.name, clientName: project.client.imported.name };
}

function projectRatesOf(plan: ImportPlan) {
  return plan.projects
    .filter(({ imported }) => imported.hourlyRateAsked)
    .map(({ imported, client }) => ({
      project: imported.sourceId,
      projectName: imported.name,
      clientName: client.imported.name,
      currency: client.currency,
      hourlyRate: imported.hourlyRate && moneyOf(imported.hourlyRate.amount, imported.hourlyRate.currency),
    }));
}

function warningsOf(plan: ImportPlan) {
  const getsNewTime = (project: PlannedProject) => plan.timeEntries.some((entry) => entry.project === project && entry.outcome === "new");
  return [
    ...plan.projects.flatMap((project) =>
      project.warning !== null && (project.outcome === "new" || getsNewTime(project)) ? [warningOn(project.warning, project)] : [],
    ),
    ...plan.runningTimers.map(({ project }) => warningOn("running_timer", project)),
  ];
}

export async function numberingSuggestionOf(transaction: Transaction, actor: Actor, data: ImportData) {
  const suggestion = numberingAfter(data.invoiceNumbers ?? []);
  if (!suggestion || !roleAllows(actor.role, "admin")) return null;
  if (await workspaceHasFinalisedInvoices(transaction, actor.workspaceId)) return null;
  if (!(await invoiceNumberingIsDefault(transaction, actor.workspaceId))) return null;
  return suggestion;
}

export async function previewOf(transaction: Transaction, actor: Actor, staged: StagedImport) {
  const { workspaceId } = actor;
  const plan = await planImport(transaction, workspaceId, staged.source, staged.data);
  return {
    id: staged.id,
    source: staged.source,
    tool: toolOf(staged.source, staged.data),
    stagedAt: staged.stagedAt,
    expiresAt: new Date(staged.stagedAt.getTime() + keptForMilliseconds),
    counts: countsOfPlan(plan),
    ...namedOutcomes(plan),
    people: staged.data.people ?? [],
    billingSettingsHidden: staged.data.billingSettingsHidden ?? false,
    person: plan.person,
    dateOrder: staged.data.dateOrderChoice ?? null,
    projectRates: projectRatesOf(plan),
    warnings: warningsOf(plan),
    invoiceNumbering: await numberingSuggestionOf(transaction, actor, staged.data),
  };
}

export type ImportPreview = Awaited<ReturnType<typeof previewOf>>;
