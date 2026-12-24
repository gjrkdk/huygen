import {
  and,
  clients,
  eq,
  inArray,
  memberRates,
  projectMemberRates,
  projectRates,
  projects,
  taskRates,
  type BillingMode,
  type Transaction,
} from "@huygen/db";
import { isCalendarDate } from "../calendar-date";
import { sameNumberIn } from "../currency";
import { moneyOf, type Money } from "./project";
import { ProjectNotFound } from "./project-not-found";

export interface DatedRate {
  hourlyRate: Money;
  startsOn: string;
}

export interface TaskRate extends DatedRate {
  task: { id: string; name: string };
}

export interface MemberRateOnProject extends DatedRate {
  person: { id: string; name: string };
}

export type RateHistory = { newestFirst: DatedRate[] };

export interface RatesOfProject {
  billingMode: BillingMode;
  project: RateHistory;
  byTask: Map<string, RateHistory>;
  byMember: Map<string, RateHistory>;
  byMemberOnProject: Map<string, RateHistory>;
}

export interface ResolvedRate extends DatedRate {
  by: "task" | "person_on_project" | "person" | "project";
}

interface EntryToRate {
  userId: string;
  taskId: string | null;
  date: string;
}

export function startsOnProblem(startsOn: string) {
  return isCalendarDate(startsOn) ? undefined : "A rate needs a start date, such as 2026-12-04.";
}

export function rateCovering({ newestFirst }: RateHistory, date: string): DatedRate {
  const earliest = newestFirst.at(-1)!;
  return newestFirst.find((rate) => rate.startsOn <= date) ?? earliest;
}

function startedRateOf(history: RateHistory | undefined, date: string) {
  return history?.newestFirst.find((rate) => rate.startsOn <= date);
}

export function rateOfEntry(rates: RatesOfProject, entry: EntryToRate, billingMode = rates.billingMode): ResolvedRate {
  const taskRate = entry.taskId === null ? undefined : startedRateOf(rates.byTask.get(entry.taskId), entry.date);
  if (taskRate) return { ...taskRate, by: "task" };
  if (billingMode === "person") {
    const onProject = startedRateOf(rates.byMemberOnProject.get(entry.userId), entry.date);
    if (onProject) return { ...onProject, by: "person_on_project" };
    const personRate = startedRateOf(rates.byMember.get(entry.userId), entry.date);
    if (personRate) return { ...personRate, by: "person" };
  }
  return { ...rateCovering(rates.project, entry.date), by: "project" };
}

type RateRow = { startsOn: string; amount: number; currency: string };

function historyOf(rows: RateRow[], inCurrency?: string): RateHistory {
  return {
    newestFirst: rows
      .map(({ startsOn, amount, currency }) => {
        const rate = inCurrency === undefined ? { amount, currency } : sameNumberIn(amount, currency, inCurrency);
        return { hourlyRate: moneyOf(rate.amount, rate.currency), startsOn };
      })
      .toSorted((a, b) => b.startsOn.localeCompare(a.startsOn)),
  };
}

export function historiesBy<Key extends string>(rows: (RateRow & Record<Key, string>)[], key: Key, inCurrency?: string) {
  const keys = [...new Set(rows.map((row) => row[key]))];
  return new Map(keys.map((value) => [value, historyOf(rows.filter((row) => row[key] === value), inCurrency)]));
}

export async function selectMemberRates(transaction: Transaction, workspaceId: string) {
  return transaction
    .select({
      userId: memberRates.userId,
      startsOn: memberRates.startsOn,
      amount: memberRates.hourlyRateAmount,
      currency: memberRates.hourlyRateCurrency,
    })
    .from(memberRates)
    .where(eq(memberRates.workspaceId, workspaceId));
}

export async function selectRates(transaction: Transaction, workspaceId: string, projectIds: string[]) {
  const projectsToRate = await transaction
    .select({ id: projects.id, billingMode: projects.billingMode, currency: clients.currency })
    .from(projects)
    .innerJoin(clients, and(eq(clients.workspaceId, projects.workspaceId), eq(clients.id, projects.clientId)))
    .where(and(eq(projects.workspaceId, workspaceId), inArray(projects.id, projectIds)));
  const memberRows = await selectMemberRates(transaction, workspaceId);
  const memberRatesIn = new Map(
    [...new Set(projectsToRate.map((project) => project.currency))].map((currency) => [currency, historiesBy(memberRows, "userId", currency)]),
  );
  const projectRows = await transaction
    .select({
      projectId: projectRates.projectId,
      startsOn: projectRates.startsOn,
      amount: projectRates.hourlyRateAmount,
      currency: projectRates.hourlyRateCurrency,
    })
    .from(projectRates)
    .where(and(eq(projectRates.workspaceId, workspaceId), inArray(projectRates.projectId, projectIds)));
  const taskRows = await transaction
    .select({
      projectId: taskRates.projectId,
      taskId: taskRates.taskId,
      startsOn: taskRates.startsOn,
      amount: taskRates.hourlyRateAmount,
      currency: taskRates.hourlyRateCurrency,
    })
    .from(taskRates)
    .where(and(eq(taskRates.workspaceId, workspaceId), inArray(taskRates.projectId, projectIds)));
  const memberOnProjectRows = await transaction
    .select({
      projectId: projectMemberRates.projectId,
      userId: projectMemberRates.userId,
      startsOn: projectMemberRates.startsOn,
      amount: projectMemberRates.hourlyRateAmount,
      currency: projectMemberRates.hourlyRateCurrency,
    })
    .from(projectMemberRates)
    .where(and(eq(projectMemberRates.workspaceId, workspaceId), inArray(projectMemberRates.projectId, projectIds)));
  return new Map<string, RatesOfProject>(
    projectsToRate.map(({ id, billingMode, currency }) => [
      id,
      {
        billingMode,
        project: historyOf(projectRows.filter((row) => row.projectId === id)),
        byTask: historiesBy(
          taskRows.filter((row) => row.projectId === id),
          "taskId",
        ),
        byMember: memberRatesIn.get(currency)!,
        byMemberOnProject: historiesBy(
          memberOnProjectRows.filter((row) => row.projectId === id),
          "userId",
        ),
      },
    ]),
  );
}

export async function selectRatesOfProject(transaction: Transaction, workspaceId: string, projectId: string) {
  const rates = (await selectRates(transaction, workspaceId, [projectId])).get(projectId);
  if (!rates) throw new ProjectNotFound();
  return rates;
}

export async function lockProjectForNewRate(transaction: Transaction, workspaceId: string, projectId: string) {
  const ofProject = and(eq(projects.workspaceId, workspaceId), eq(projects.id, projectId));
  const [project] = await transaction
    .select({ currency: clients.currency, billingMode: projects.billingMode })
    .from(projects)
    .innerJoin(clients, and(eq(clients.workspaceId, projects.workspaceId), eq(clients.id, projects.clientId)))
    .where(ofProject)
    .for("share", { of: clients });
  const [locked] = await transaction.select({ id: projects.id }).from(projects).where(ofProject).for("update");
  if (!project || !locked) throw new ProjectNotFound();
  return project;
}
