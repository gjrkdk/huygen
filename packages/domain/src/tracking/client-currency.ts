import {
  and,
  eq,
  inArray,
  inWorkspace,
  projectMemberRates,
  projectRates,
  projects,
  taskRates,
  timeEntries,
  type Database,
  type SQL,
  type Transaction,
} from "@huygen/db";
import { draftIdsOf, hasFinalisedInvoices } from "../billing/invoice-store";
import { sameNumberIn, type Currency } from "../currency";
import { refuseUnlessAdmin } from "../identity/admins-only";
import type { Actor } from "../identity/identity";
import { rejectInvalid } from "../invalid-input";
import { findClient } from "./client";
import { ClientNotFound } from "./client-not-found";
import { isUuid, moneyOf, type Money } from "./project";
import { notInvoicedElsewhere } from "./time-entry";

const currencyFixedByInvoices =
  "The currency of this client cannot be changed: it has a finalised invoice or credit note, and those keep their currency.";

interface MovedRate {
  id: string;
  before: Money;
  after: Money;
}

type TableWithAnHourlyRate = typeof projectRates | typeof taskRates | typeof projectMemberRates | typeof timeEntries;

function ofProjects(table: TableWithAnHourlyRate, workspaceId: string, projectIds: string[], only?: SQL) {
  return and(eq(table.workspaceId, workspaceId), inArray(table.projectId, projectIds), only);
}

async function projectIdsOf(transaction: Transaction, workspaceId: string, clientId: string, { forUpdate = false } = {}) {
  const query = transaction
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.workspaceId, workspaceId), eq(projects.clientId, clientId)));
  return (await (forUpdate ? query.for("update") : query)).map((project) => project.id);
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
  currency: Currency,
  only?: SQL,
): Promise<MovedRate[]> {
  const rows = await transaction
    .select({ id: table.id, amount: table.hourlyRateAmount, currency: table.hourlyRateCurrency })
    .from(table)
    .where(ofProjects(table, workspaceId, projectIds, only));
  const moved = rows.map(({ id, amount, currency: from }) => ({ id, before: moneyOf(amount, from), after: sameNumberIn(amount, from, currency) }));
  const idsByAmount = new Map<number, string[]>();
  for (const { id, after } of moved) idsByAmount.set(after.amount, [...(idsByAmount.get(after.amount) ?? []), id]);
  for (const [amount, ids] of idsByAmount) {
    await transaction
      .update(table)
      .set({ hourlyRateAmount: amount, hourlyRateCurrency: currency })
      .where(and(eq(table.workspaceId, workspaceId), inArray(table.id, ids)));
  }
  return moved;
}

export async function moveRatesAndUnbilledTimeToCurrency(transaction: Transaction, workspaceId: string, clientId: string, currency: Currency) {
  const { problem, draftIds, projectIds } = await whatChangesWithCurrency(transaction, workspaceId, clientId, { forUpdate: true });
  rejectInvalid({ currency: problem ?? undefined });
  return {
    projectRates: await movedToCurrency(transaction, projectRates, workspaceId, projectIds, currency),
    taskRates: await movedToCurrency(transaction, taskRates, workspaceId, projectIds, currency),
    memberRates: await movedToCurrency(transaction, projectMemberRates, workspaceId, projectIds, currency),
    timeEntries: await movedToCurrency(transaction, timeEntries, workspaceId, projectIds, currency, notInvoicedElsewhere),
    draftIds,
  };
}

export async function previewClientCurrencyChange(database: Database, actor: Actor, clientId: string) {
  refuseUnlessAdmin(actor, "clients");
  const { workspaceId } = actor;
  if (!isUuid(clientId)) throw new ClientNotFound();
  return inWorkspace(database, workspaceId, async (transaction) => {
    if (!(await findClient(transaction, workspaceId, clientId))) throw new ClientNotFound();
    const { problem, draftIds, projectIds } = await whatChangesWithCurrency(transaction, workspaceId, clientId);
    if (problem) return { problem, rates: 0, unbilledTimeEntries: 0, drafts: 0 };
    const count = (table: TableWithAnHourlyRate, only?: SQL) => transaction.$count(table, ofProjects(table, workspaceId, projectIds, only));
    return {
      problem,
      rates: (await count(projectRates)) + (await count(taskRates)) + (await count(projectMemberRates)),
      unbilledTimeEntries: await count(timeEntries, notInvoicedElsewhere),
      drafts: draftIds.length,
    };
  });
}
