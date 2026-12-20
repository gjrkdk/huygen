import { and, eq, imports, inWorkspace, type Database } from "@huygen/db";
import { refuseWhileReadOnly } from "../../identity/read-only-workspace";
import type { Actor } from "../../identity/identity";
import { rejectInvalid } from "../../invalid-input";
import { clientCurrencyProblem, hourlyRateProblem, type Money } from "../project";
import { currencyClashOf, rowsImportedBy, type StagedCsv } from "./csv/csv-source";
import type { DateOrder } from "./csv/csv-values";
import type { ImportedAmount } from "./import-data";
import { previewOf, stagedImport, stagedImportOf, type ImportPreview, type StagedImport, type StoredImport } from "./staged-import";
import { refuseUnlessAdmin } from "../../identity/admins-only";

export interface ImportChange {
  person?: string | undefined;
  dateOrder?: DateOrder | undefined;
  projectRates?: { project: string; hourlyRate: Money | null }[] | undefined;
}

function personProblem(staged: StagedImport, person: string | undefined) {
  if (person === undefined) return undefined;
  if (!(staged.data.people ?? []).some(({ sourceId }) => sourceId === person)) return `Choose a person from the ${staged.source === "csv" ? "file" : "account"}.`;
  return staged.source === "csv" ? currencyClashOf(rowsImportedBy((staged.stored as StagedCsv).rows, person)) : undefined;
}

function dateOrderProblem(staged: StagedImport, dateOrder: DateOrder | undefined) {
  if (dateOrder === undefined || staged.data.dateOrderChoice?.choices.includes(dateOrder)) return undefined;
  return "Choose one of the date orders the file can be read in.";
}

function projectRatesProblem(preview: ImportPreview, projectRates: ImportChange["projectRates"]) {
  for (const { project, hourlyRate } of projectRates ?? []) {
    const asked = preview.projectRates.find((asking) => asking.project === project);
    if (!asked) return "Enter rates only for the projects the preview asks a rate for.";
    const problem = hourlyRate && (hourlyRateProblem(hourlyRate) ?? clientCurrencyProblem(hourlyRate, asked.currency));
    if (problem) return problem;
  }
  return undefined;
}

function ratesAfter(current: Record<string, ImportedAmount> | undefined, projectRates: NonNullable<ImportChange["projectRates"]>) {
  const rates = { ...current };
  for (const { project, hourlyRate } of projectRates) {
    if (hourlyRate) rates[project] = hourlyRate;
    else delete rates[project];
  }
  return rates;
}

export function changeImport(database: Database, actor: Actor, importId: string, { person, dateOrder, projectRates }: ImportChange) {
  refuseUnlessAdmin(actor, "imports");
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    await refuseWhileReadOnly(transaction, actor);
    const staged = await stagedImportOf(transaction, actor, importId);
    rejectInvalid<keyof ImportChange>({
      person: personProblem(staged, person),
      dateOrder: dateOrderProblem(staged, dateOrder),
      projectRates: projectRatesProblem(await previewOf(transaction, actor, staged), projectRates),
    });
    const current = staged.stored as { projectRates?: Record<string, ImportedAmount> };
    const stored = {
      ...staged.stored,
      ...(person !== undefined && { person }),
      ...(dateOrder !== undefined && { dateOrder }),
      ...(projectRates !== undefined && { projectRates: ratesAfter(current.projectRates, projectRates) }),
    } as StoredImport;
    await transaction
      .update(imports)
      .set({ stagedData: stored })
      .where(and(eq(imports.workspaceId, actor.workspaceId), eq(imports.id, staged.id)));
    return previewOf(transaction, actor, stagedImport(staged, stored));
  });
}
