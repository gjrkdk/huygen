import { and, clients, eq, inArray, projectRates, projects, taskRates, type Transaction } from "@huygen/db";
import { isCalendarDate } from "../calendar-date";
import { moneyOf, type Money } from "./project";
import { ProjectNotFound } from "./project-not-found";

export interface ProjectRate {
  hourlyRate: Money;
  startsOn: string;
}

export interface TaskRate extends ProjectRate {
  task: { id: string; name: string };
}

export type RateHistory = { newestFirst: ProjectRate[] };

export interface RatesOfProject {
  project: RateHistory;
  byTask: Map<string, RateHistory>;
}

export interface ResolvedRate extends ProjectRate {
  taskId: string | null;
}

export function startsOnProblem(startsOn: string) {
  return isCalendarDate(startsOn) ? undefined : "A rate needs a start date, such as 2026-12-04.";
}

export function rateCovering({ newestFirst }: RateHistory, date: string): ProjectRate {
  const earliest = newestFirst.at(-1)!;
  return newestFirst.find((rate) => rate.startsOn <= date) ?? earliest;
}

export function rateOfEntry(rates: RatesOfProject, entry: { taskId: string | null; date: string }): ResolvedRate {
  const taskRate =
    entry.taskId === null
      ? undefined
      : rates.byTask.get(entry.taskId)?.newestFirst.find((rate) => rate.startsOn <= entry.date);
  if (taskRate) return { ...taskRate, taskId: entry.taskId };
  return { ...rateCovering(rates.project, entry.date), taskId: null };
}

function historyOf(rows: { startsOn: string; amount: number; currency: string }[]): RateHistory {
  return {
    newestFirst: rows
      .map(({ startsOn, amount, currency }) => ({ hourlyRate: moneyOf(amount, currency), startsOn }))
      .toSorted((a, b) => b.startsOn.localeCompare(a.startsOn)),
  };
}

export async function selectRates(transaction: Transaction, workspaceId: string, projectIds: string[]) {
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
  return new Map<string, RatesOfProject>(
    projectIds.map((projectId) => {
      const ofProject = taskRows.filter((row) => row.projectId === projectId);
      const taskIds = [...new Set(ofProject.map((row) => row.taskId))];
      return [
        projectId,
        {
          project: historyOf(projectRows.filter((row) => row.projectId === projectId)),
          byTask: new Map(taskIds.map((taskId) => [taskId, historyOf(ofProject.filter((row) => row.taskId === taskId))])),
        },
      ];
    }),
  );
}

export async function selectRatesOfProject(transaction: Transaction, workspaceId: string, projectId: string) {
  return (await selectRates(transaction, workspaceId, [projectId])).get(projectId)!;
}

export async function lockProjectForNewRate(transaction: Transaction, workspaceId: string, projectId: string) {
  const ofProject = and(eq(projects.workspaceId, workspaceId), eq(projects.id, projectId));
  const [client] = await transaction
    .select({ currency: clients.currency })
    .from(projects)
    .innerJoin(clients, and(eq(clients.workspaceId, projects.workspaceId), eq(clients.id, projects.clientId)))
    .where(ofProject)
    .for("share", { of: clients });
  if (!client) throw new ProjectNotFound();
  await transaction.select({ id: projects.id }).from(projects).where(ofProject).for("update");
  return client.currency;
}
