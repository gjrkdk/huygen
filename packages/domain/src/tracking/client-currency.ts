import {
  and,
  eq,
  inArray,
  projectRates,
  projects,
  sql,
  taskRates,
  timeEntries,
  inWorkspace,
  type Database,
  type Transaction,
} from "@huygen/db";
import { draftIdsOf, hasFinalisedInvoices } from "../billing/invoice-store";
import { decimalsOf, type Currency } from "../currency";
import type { Actor } from "../identity/identity";
import { rejectInvalid } from "../invalid-input";
import { findClient } from "./client";
import { ClientNotFound } from "./client-not-found";
import { isUuid } from "./project";

export const currencyFixedByInvoices =
  "The currency of this client cannot be changed: it has a finalised invoice or credit note, and those keep their currency.";

export interface ChangedWithCurrency {
  projectRateIds: string[];
  taskRateIds: string[];
  timeEntryIds: string[];
  draftIds: string[];
}

async function projectIdsOf(transaction: Transaction, workspaceId: string, clientId: string, { forUpdate = false } = {}) {
  const query = transaction
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.workspaceId, workspaceId), eq(projects.clientId, clientId)));
  return (await (forUpdate ? query.for("update") : query)).map((project) => project.id);
}

function amountIn<Column>(column: Column, from: string, to: Currency) {
  const shift = decimalsOf(to) - decimalsOf(from);
  if (shift >= 0) return sql`${column} * ${10 ** shift}`;
  return sql`round(${column}::numeric / ${10 ** -shift})::integer`;
}

type TableWithAnHourlyRate = typeof projectRates | typeof taskRates | typeof timeEntries;

function ofProjects(table: TableWithAnHourlyRate, workspaceId: string, projectIds: string[]) {
  return and(eq(table.workspaceId, workspaceId), inArray(table.projectId, projectIds));
}

async function whatChangesWithCurrency(transaction: Transaction, workspaceId: string, clientId: string, { forUpdate = false } = {}) {
  const draftIds = await draftIdsOf(transaction, workspaceId, clientId, { forUpdate });
  const problem = (await hasFinalisedInvoices(transaction, workspaceId, clientId)) ? currencyFixedByInvoices : null;
  const projectIds = await projectIdsOf(transaction, workspaceId, clientId, { forUpdate });
  return { problem, draftIds, projectIds };
}

async function movedToCurrency(
  transaction: Transaction,
  table: TableWithAnHourlyRate,
  workspaceId: string,
  projectIds: string[],
  from: Currency,
  to: Currency,
) {
  const moved = await transaction
    .update(table)
    .set({ hourlyRateAmount: amountIn(table.hourlyRateAmount, from, to), hourlyRateCurrency: to })
    .where(ofProjects(table, workspaceId, projectIds))
    .returning({ id: table.id });
  return moved.map(({ id }) => id);
}

export async function moveRatesAndUnbilledTimeToCurrency(
  transaction: Transaction,
  workspaceId: string,
  clientId: string,
  from: Currency,
  to: Currency,
): Promise<ChangedWithCurrency> {
  const { problem, draftIds, projectIds } = await whatChangesWithCurrency(transaction, workspaceId, clientId, { forUpdate: true });
  rejectInvalid({ currency: problem ?? undefined });
  return {
    projectRateIds: await movedToCurrency(transaction, projectRates, workspaceId, projectIds, from, to),
    taskRateIds: await movedToCurrency(transaction, taskRates, workspaceId, projectIds, from, to),
    timeEntryIds: await movedToCurrency(transaction, timeEntries, workspaceId, projectIds, from, to),
    draftIds,
  };
}

const nothingChanges = { rates: 0, unbilledTimeEntries: 0, drafts: 0 };

export async function previewClientCurrencyChange(database: Database, actor: Actor, clientId: string) {
  const { workspaceId } = actor;
  if (!isUuid(clientId)) throw new ClientNotFound();
  return inWorkspace(database, workspaceId, async (transaction) => {
    if (!(await findClient(transaction, workspaceId, clientId))) throw new ClientNotFound();
    const { problem, draftIds, projectIds } = await whatChangesWithCurrency(transaction, workspaceId, clientId);
    if (problem) return { changeable: false, problem, ...nothingChanges };
    const count = (table: TableWithAnHourlyRate) => transaction.$count(table, ofProjects(table, workspaceId, projectIds));
    return {
      changeable: true,
      problem,
      rates: (await count(projectRates)) + (await count(taskRates)),
      unbilledTimeEntries: await count(timeEntries),
      drafts: draftIds.length,
    };
  });
}
