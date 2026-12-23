import {
  and,
  asc,
  clients,
  eq,
  gte,
  inWorkspace,
  lte,
  members,
  projects,
  tasks,
  timeEntries,
  users,
  type Database,
  type SQL,
  type Transaction,
} from "@huygen/db";
import { amountOf, invoicedTimeOf } from "../billing/invoice";
import { refuseUnlessAdmin } from "../identity/admins-only";
import type { Actor } from "../identity/identity";
import { membershipOfEntry, personColumns, shownNameOf, userOfMembership } from "../identity/person";
import { invoiceRoundingOf } from "../identity/invoice-rounding";
import { isAdmin } from "../identity/roles";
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
  amounts?: Money[];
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
  person: string;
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
  durationMinutes: number;
  note: string | null;
  client: Named;
  project: Named;
  task: Named | null;
  billable: boolean;
  hourlyRate: Money;
  person: string;
}

type EntryFilter = UnbilledTimeFilter & { projectId?: string | undefined };

const noClient = "Choose a client.";
const noProject = "Choose a project.";

function idProblem(id: string | undefined, problem: string) {
  return id === undefined || isUuid(id) ? undefined : problem;
}

export function chosenProblems({ clientId, projectId }: Pick<TimeSummaryFilter, "clientId" | "projectId">) {
  return { clientId: idProblem(clientId, noClient), projectId: idProblem(projectId, noProject) };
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
  for (const { hourlyRate, durationMinutes } of billable) {
    const key = `${hourlyRate.currency} ${hourlyRate.amount}`;
    minutesByRate.set(key, { rate: hourlyRate, minutes: (minutesByRate.get(key)?.minutes ?? 0) + durationMinutes });
  }
  return {
    minutes: sumOf(entries.map(({ durationMinutes }) => durationMinutes)),
    billableMinutes: sumOf(billable.map(({ durationMinutes }) => durationMinutes)),
    amounts: perCurrency([...minutesByRate.values()].map(({ minutes, rate }) => amountOf(minutes, rate))),
  };
}

function withoutAmounts(totals: Totals): Totals {
  const shown = { ...totals };
  delete shown.amounts;
  return shown;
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
      ...personColumns,
    })
    .from(timeEntries)
    .innerJoin(members, membershipOfEntry)
    .innerJoin(users, userOfMembership)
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
    durationMinutes: row.durationMinutes ?? row.minutesBeforeRun,
    note: row.note,
    client: { id: row.clientId, name: row.clientName },
    project: { id: row.projectId, name: row.projectName },
    task: row.taskId === null || row.taskName === null ? null : { id: row.taskId, name: row.taskName },
    billable: row.taskBillable ?? true,
    hourlyRate: moneyOf(row.amount, row.currency),
    person: shownNameOf(row),
  }));
}

export async function summariseTime(database: Database, actor: Actor, filter: TimeSummaryFilter): Promise<TimeSummary> {
  const { from, to, clientId, projectId } = filter;
  rejectInvalid<keyof TimeSummaryFilter>({
    ...periodProblems(from, to, { required: true }),
    ...chosenProblems({ clientId, projectId }),
  });
  const admin = isAdmin(actor);
  const onlyOwnTime = admin ? undefined : eq(timeEntries.userId, actor.userId);
  const entries = await inWorkspace(database, actor.workspaceId, (transaction) =>
    selectEntries(transaction, actor.workspaceId, { from, to, clientId, projectId }, onlyOwnTime),
  );
  const totalsSeen = (seen: Entry[]) => (admin ? totalsOf(seen) : withoutAmounts(totalsOf(seen)));
  return {
    period: { from, to },
    ...totalsSeen(entries),
    clients: groupedBy(entries, (entry) => entry.client).map(({ key: client, entries: ofClient }) => ({
      client,
      ...totalsSeen(ofClient),
      projects: groupedBy(ofClient, (entry) => entry.project).map(({ key: project, entries: onProject }) => ({
        project,
        ...totalsSeen(onProject),
      })),
    })),
  };
}

export async function listUnbilledTime(database: Database, actor: Actor, filter: UnbilledTimeFilter = {}): Promise<UnbilledTime> {
  refuseUnlessAdmin(actor, "invoices");
  const { from, to, clientId } = filter;
  rejectInvalid<keyof UnbilledTimeFilter>({ ...periodProblems(from, to, { required: false }), clientId: idProblem(clientId, noClient) });
  const { entries, rounding } = await inWorkspace(database, actor.workspaceId, async (transaction) => ({
    entries: await selectEntries(transaction, actor.workspaceId, { from, to, clientId }, invoiceable),
    rounding: await invoiceRoundingOf(transaction, actor.workspaceId),
  }));
  const invoicedTime = invoicedTimeOf(entries, rounding);
  const invoicedMinutesOf = new Map(invoicedTime.flatMap((line) => line.entries.map(({ id, invoicedMinutes }) => [id, invoicedMinutes])));
  return {
    minutes: sumOf(entries.map(({ durationMinutes }) => durationMinutes)),
    invoicedMinutes: sumOf(invoicedTime.map(({ minutes }) => minutes)),
    amounts: perCurrency(invoicedTime.map(({ amount }) => amount)),
    entries: entries.map(({ id, date, durationMinutes, note, client, project, task, hourlyRate, person }) => ({
      id,
      date,
      durationMinutes,
      invoicedMinutes: invoicedMinutesOf.get(id)!,
      note,
      client,
      project,
      task,
      hourlyRate,
      person,
    })),
  };
}
