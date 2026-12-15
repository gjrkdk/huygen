import { and, asc, clients, eq, gte, inWorkspace, isNotNull, isNull, lte, or, projects, tasks, timeEntries, type Database } from "@huygen/db";
import { amountOf } from "../billing/invoice";
import { isCalendarDate } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { rejectInvalid } from "../invalid-input";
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
  note: string | null;
  client: Named;
  project: Named;
  task: Named | null;
  hourlyRate: Money;
  amount: Money;
}

export interface UnbilledTime {
  minutes: number;
  amounts: Money[];
  entries: UnbilledTimeEntry[];
}

interface Entry {
  minutes: number;
  billable: boolean;
  hourlyRate: Money;
}

const noFrom = "Enter the first day of the period, such as 2026-11-01.";
const noTo = "Enter the last day of the period, such as 2026-11-30.";
const toBeforeFrom = "The last day of the period cannot be before the first.";
const noClient = "Choose a client.";
const noProject = "Choose a project.";

function periodProblems(from: string | undefined, to: string | undefined, required: boolean) {
  const fromProblem = from === undefined ? (required ? noFrom : undefined) : isCalendarDate(from) ? undefined : noFrom;
  const toProblem = to === undefined ? (required ? noTo : undefined) : isCalendarDate(to) ? undefined : noTo;
  const reversed = !fromProblem && !toProblem && from !== undefined && to !== undefined && to < from;
  return { from: fromProblem, to: toProblem ?? (reversed ? toBeforeFrom : undefined) };
}

function idProblem(id: string | undefined, problem: string) {
  return id === undefined || isUuid(id) ? undefined : problem;
}

function totalsOf(entries: Entry[]): Totals {
  const billable = entries.filter((entry) => entry.billable);
  const minutesByRate = new Map<string, { rate: Money; minutes: number }>();
  for (const { hourlyRate, minutes } of billable) {
    const key = `${hourlyRate.currency} ${hourlyRate.amount}`;
    minutesByRate.set(key, { rate: hourlyRate, minutes: (minutesByRate.get(key)?.minutes ?? 0) + minutes });
  }
  const amountByCurrency = new Map<string, Money>();
  for (const { rate, minutes } of minutesByRate.values()) {
    const { amount, currency } = amountOf(minutes, rate);
    amountByCurrency.set(currency, moneyOf((amountByCurrency.get(currency)?.amount ?? 0) + amount, currency));
  }
  return {
    minutes: entries.reduce((sum, { minutes }) => sum + minutes, 0),
    billableMinutes: billable.reduce((sum, { minutes }) => sum + minutes, 0),
    amounts: [...amountByCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
  };
}

function groupedBy<Item>(items: Item[], keyOf: (item: Item) => Named) {
  const groups = new Map<string, { key: Named; items: Item[] }>();
  for (const item of items) {
    const key = keyOf(item);
    groups.set(key.id, { key, items: [...(groups.get(key.id)?.items ?? []), item] });
  }
  return [...groups.values()].sort((a, b) => a.key.name.localeCompare(b.key.name) || a.key.id.localeCompare(b.key.id));
}

function selectEntries(database: Database, actor: Actor, filter: UnbilledTimeFilter & { projectId?: string | undefined; unbilled: boolean }) {
  return inWorkspace(database, actor.workspaceId, (transaction) =>
    transaction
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
          eq(timeEntries.workspaceId, actor.workspaceId),
          filter.clientId === undefined ? undefined : eq(clients.id, filter.clientId),
          filter.projectId === undefined ? undefined : eq(projects.id, filter.projectId),
          filter.from === undefined ? undefined : gte(timeEntries.date, filter.from),
          filter.to === undefined ? undefined : lte(timeEntries.date, filter.to),
          filter.unbilled
            ? and(isNull(timeEntries.invoiceLineId), isNotNull(timeEntries.durationMinutes), or(isNull(timeEntries.taskId), eq(tasks.billable, true)))
            : undefined,
        ),
      )
      .orderBy(asc(timeEntries.date), asc(timeEntries.createdAt)),
  ).then((rows) =>
    rows.map((row) => ({
      id: row.id,
      date: row.date,
      minutes: row.durationMinutes ?? row.minutesBeforeRun,
      note: row.note,
      client: { id: row.clientId, name: row.clientName },
      project: { id: row.projectId, name: row.projectName },
      task: row.taskId === null ? null : { id: row.taskId, name: row.taskName! },
      billable: row.taskBillable ?? true,
      hourlyRate: moneyOf(row.amount, row.currency),
    })),
  );
}

export async function summariseTime(database: Database, actor: Actor, filter: TimeSummaryFilter): Promise<TimeSummary> {
  const { from, to, clientId, projectId } = filter;
  rejectInvalid<keyof TimeSummaryFilter>({
    ...periodProblems(from, to, true),
    clientId: idProblem(clientId, noClient),
    projectId: idProblem(projectId, noProject),
  });
  const entries = await selectEntries(database, actor, { from, to, clientId, projectId, unbilled: false });
  return {
    period: { from, to },
    ...totalsOf(entries),
    clients: groupedBy(entries, (entry) => entry.client).map(({ key: client, items }) => ({
      client,
      ...totalsOf(items),
      projects: groupedBy(items, (entry) => entry.project).map(({ key: project, items: onProject }) => ({
        project,
        ...totalsOf(onProject),
      })),
    })),
  };
}

export async function listUnbilledTime(database: Database, actor: Actor, filter: UnbilledTimeFilter = {}): Promise<UnbilledTime> {
  const { from, to, clientId } = filter;
  rejectInvalid<keyof UnbilledTimeFilter>({ ...periodProblems(from, to, false), clientId: idProblem(clientId, noClient) });
  const entries = await selectEntries(database, actor, { from, to, clientId, unbilled: true });
  const { minutes, amounts } = totalsOf(entries);
  return {
    minutes,
    amounts,
    entries: entries.map(({ id, date, minutes: durationMinutes, note, client, project, task, hourlyRate }) => ({
      id,
      date,
      durationMinutes,
      note,
      client,
      project,
      task,
      hourlyRate,
      amount: amountOf(durationMinutes, hourlyRate),
    })),
  };
}
