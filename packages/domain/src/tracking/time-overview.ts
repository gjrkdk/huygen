import { and, asc, clients, eq, gte, inWorkspace, lte, projects, tasks, timeEntries, type Database, type SQL, type Transaction } from "@huygen/db";
import { amountOf, linesOf } from "../billing/invoice";
import { standardTreatment } from "../billing/tax";
import type { Actor } from "../identity/identity";
import { invoiceRoundingOf } from "../identity/invoice-rounding";
import { rejectInvalid } from "../invalid-input";
import { periodProblems } from "../period";
import { invoiceable } from "./invoiceable-time";
import { isUuid, moneyOf, type Money } from "./project";

export interface TimePeriod {
  from: string;
  to: string;
}

export interface TimeSummaryFilter extends TimePeriod {
  clientId?: string | undefined;
  projectId?: string | undefined;
}

export interface UnbilledTimeFilter {
  clientId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
}

interface Named {
  id: string;
  name: string;
}

interface Totals {
  minutes: number;
  billableMinutes: number;
  amounts: Money[];
}

export interface TimeSummary extends Totals {
  period: TimePeriod;
  clients: (Totals & { client: Named; projects: (Totals & { project: Named })[] })[];
}

export interface UnbilledTimeEntry {
  id: string;
  date: string;
  durationMinutes: number;
  invoicedMinutes: number;
  note: string | null;
  client: Named;
  project: Named;
  task: Named | null;
  hourlyRate: Money;
}

export interface UnbilledTime {
  minutes: number;
  invoicedMinutes: number;
  amounts: Money[];
  entries: UnbilledTimeEntry[];
}

interface Entry {
  id: string;
  date: string;
  minutes: number;
  note: string | null;
  client: Named;
  project: Named;
  task: Named | null;
  billable: boolean;
  hourlyRate: Money;
}

type EntryFilter = UnbilledTimeFilter & { projectId?: string | undefined };

const noClient = "Choose a client.";
const noProject = "Choose a project.";

function idProblem(id: string | undefined, problem: string) {
  return id === undefined || isUuid(id) ? undefined : problem;
}

function sumOf(numbers: number[]) {
  return numbers.reduce((sum, number) => sum + number, 0);
}

function perCurrency(amounts: Money[]) {
  const byCurrency = new Map<string, Money>();
  for (const { amount, currency } of amounts) {
    byCurrency.set(currency, moneyOf((byCurrency.get(currency)?.amount ?? 0) + amount, currency));
  }
  return [...byCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

function totalsOf(entries: Entry[]): Totals {
  const billable = entries.filter((entry) => entry.billable);
  const minutesByRate = new Map<string, { rate: Money; minutes: number }>();
  for (const { hourlyRate, minutes } of billable) {
    const key = `${hourlyRate.currency} ${hourlyRate.amount}`;
    minutesByRate.set(key, { rate: hourlyRate, minutes: (minutesByRate.get(key)?.minutes ?? 0) + minutes });
  }
  return {
    minutes: sumOf(entries.map(({ minutes }) => minutes)),
    billableMinutes: sumOf(billable.map(({ minutes }) => minutes)),
    amounts: perCurrency([...minutesByRate.values()].map(({ minutes, rate }) => amountOf(minutes, rate))),
  };
}

function groupedBy(entries: Entry[], keyOf: (entry: Entry) => Named) {
  const groups = new Map<string, { key: Named; entries: Entry[] }>();
  for (const entry of entries) {
    const key = keyOf(entry);
    groups.set(key.id, { key, entries: [...(groups.get(key.id)?.entries ?? []), entry] });
  }
  return [...groups.values()].sort((a, b) => a.key.name.localeCompare(b.key.name) || a.key.id.localeCompare(b.key.id));
}

async function selectEntries(transaction: Transaction, workspaceId: string, filter: EntryFilter, only?: SQL): Promise<Entry[]> {
  const rows = await transaction
    .select({
      id: timeEntries.id,
      date: timeEntries.date,
      durationMinutes: timeEntries.durationMinutes,
      minutesBeforeRun: timeEntries.minutesBeforeRun,
      note: timeEntries.note,
      clientId: clients.id,
      clientName: clients.name,
      projectId: projects.id,
      projectName: projects.name,
      taskId: tasks.id,
      taskName: tasks.name,
      taskBillable: tasks.billable,
      amount: timeEntries.hourlyRateAmount,
      currency: timeEntries.hourlyRateCurrency,
    })
    .from(timeEntries)
    .innerJoin(projects, and(eq(projects.workspaceId, timeEntries.workspaceId), eq(projects.id, timeEntries.projectId)))
    .innerJoin(clients, and(eq(clients.workspaceId, projects.workspaceId), eq(clients.id, projects.clientId)))
    .leftJoin(tasks, and(eq(tasks.workspaceId, timeEntries.workspaceId), eq(tasks.id, timeEntries.taskId)))
    .where(
      and(
        eq(timeEntries.workspaceId, workspaceId),
        filter.clientId === undefined ? undefined : eq(clients.id, filter.clientId),
        filter.projectId === undefined ? undefined : eq(projects.id, filter.projectId),
        filter.from === undefined ? undefined : gte(timeEntries.date, filter.from),
        filter.to === undefined ? undefined : lte(timeEntries.date, filter.to),
        only,
      ),
    )
    .orderBy(asc(timeEntries.date), asc(timeEntries.createdAt));
  return rows.map((row) => ({
    id: row.id,
    date: row.date,
    minutes: row.durationMinutes ?? row.minutesBeforeRun,
    note: row.note,
    client: { id: row.clientId, name: row.clientName },
    project: { id: row.projectId, name: row.projectName },
    task: row.taskId === null || row.taskName === null ? null : { id: row.taskId, name: row.taskName },
    billable: row.taskBillable ?? true,
    hourlyRate: moneyOf(row.amount, row.currency),
  }));
}

export async function summariseTime(database: Database, actor: Actor, filter: TimeSummaryFilter): Promise<TimeSummary> {
  const { from, to, clientId, projectId } = filter;
  rejectInvalid<keyof TimeSummaryFilter>({
    ...periodProblems(from, to, { required: true }),
    clientId: idProblem(clientId, noClient),
    projectId: idProblem(projectId, noProject),
  });
  const entries = await inWorkspace(database, actor.workspaceId, (transaction) =>
    selectEntries(transaction, actor.workspaceId, { from, to, clientId, projectId }),
  );
  return {
    period: { from, to },
    ...totalsOf(entries),
    clients: groupedBy(entries, (entry) => entry.client).map(({ key: client, entries: ofClient }) => ({
      client,
      ...totalsOf(ofClient),
      projects: groupedBy(ofClient, (entry) => entry.project).map(({ key: project, entries: onProject }) => ({
        project,
        ...totalsOf(onProject),
      })),
    })),
  };
}

export async function listUnbilledTime(database: Database, actor: Actor, filter: UnbilledTimeFilter = {}): Promise<UnbilledTime> {
  const { from, to, clientId } = filter;
  rejectInvalid<keyof UnbilledTimeFilter>({ ...periodProblems(from, to, { required: false }), clientId: idProblem(clientId, noClient) });
  const { entries, rounding } = await inWorkspace(database, actor.workspaceId, async (transaction) => ({
    entries: await selectEntries(transaction, actor.workspaceId, { from, to, clientId }, invoiceable),
    rounding: await invoiceRoundingOf(transaction, actor.workspaceId),
  }));
  const asDraftLines = linesOf(
    entries.map(({ minutes, ...entry }) => ({ ...entry, durationMinutes: minutes })),
    0,
    rounding,
    standardTreatment,
  );
  const invoicedMinutesOf = new Map(asDraftLines.flatMap(({ entries: onLine }) => onLine.map(({ id, invoicedMinutes }) => [id, invoicedMinutes])));
  return {
    minutes: sumOf(entries.map(({ minutes }) => minutes)),
    invoicedMinutes: sumOf(asDraftLines.map(({ minutes }) => minutes)),
    amounts: perCurrency(asDraftLines.map(({ amount }) => amount)),
    entries: entries.map(({ id, date, minutes, note, client, project, task, hourlyRate }) => ({
      id,
      date,
      durationMinutes: minutes,
      invoicedMinutes: invoicedMinutesOf.get(id) ?? minutes,
      note,
      client,
      project,
      task,
      hourlyRate,
    })),
  };
}
