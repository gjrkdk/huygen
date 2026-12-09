import { and, asc, clients, eq, projects, projectTasks, tasks, type Transaction } from "@huygen/db";
import { rateValidOn, selectRateHistories, todayInUtc, type ProjectRate } from "./project-rate";
import { taskColumns, type Task } from "./task";

export const currencies = ["EUR"] as const;

export interface Money {
  amount: number;
  currency: (typeof currencies)[number];
}

export interface Project {
  id: string;
  name: string;
  client: { id: string; name: string };
  hourlyRate: Money;
  rates: ProjectRate[];
  tasks: Task[];
}

export function moneyOf(amount: number, currency: string): Money {
  return { amount, currency: currency as Money["currency"] };
}

export function hourlyRateColumns(rate: Money) {
  return { hourlyRateAmount: rate.amount, hourlyRateCurrency: rate.currency };
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string) {
  return uuid.test(value);
}

export function hourlyRateProblem(rate: Money) {
  if (!Number.isSafeInteger(rate.amount)) return "An hourly rate is a whole number of cents.";
  if (rate.amount < 0) return "An hourly rate cannot be negative.";
  if (!currencies.includes(rate.currency)) return "An hourly rate is in euros (EUR).";
  return undefined;
}

export async function selectProjects(
  transaction: Transaction,
  workspaceId: string,
  projectId?: string,
): Promise<Project[]> {
  const rows = await transaction
    .select({
      id: projects.id,
      name: projects.name,
      clientId: clients.id,
      clientName: clients.name,
    })
    .from(projects)
    .innerJoin(clients, and(eq(clients.workspaceId, projects.workspaceId), eq(clients.id, projects.clientId)))
    .where(and(eq(projects.workspaceId, workspaceId), projectId === undefined ? undefined : eq(projects.id, projectId)))
    .orderBy(asc(projects.name), asc(projects.createdAt));
  const histories = await selectRateHistories(
    transaction,
    workspaceId,
    rows.map((row) => row.id),
  );
  const tasksByProject = await selectTasksByProject(transaction, workspaceId, projectId);
  const today = todayInUtc();
  return rows.map(({ id, name, clientId, clientName }) => {
    const history = histories.get(id)!;
    return {
      id,
      name,
      client: { id: clientId, name: clientName },
      hourlyRate: rateValidOn(history, today),
      rates: history.newestFirst,
      tasks: tasksByProject.get(id) ?? [],
    };
  });
}

async function selectTasksByProject(transaction: Transaction, workspaceId: string, projectId?: string) {
  const rows = await transaction
    .select({ projectId: projectTasks.projectId, ...taskColumns })
    .from(projectTasks)
    .innerJoin(tasks, and(eq(tasks.workspaceId, projectTasks.workspaceId), eq(tasks.id, projectTasks.taskId)))
    .where(
      and(
        eq(projectTasks.workspaceId, workspaceId),
        projectId === undefined ? undefined : eq(projectTasks.projectId, projectId),
      ),
    )
    .orderBy(asc(tasks.name), asc(tasks.createdAt));
  const tasksByProject = new Map<string, Task[]>();
  for (const { projectId: id, ...task } of rows) {
    tasksByProject.set(id, [...(tasksByProject.get(id) ?? []), task]);
  }
  return tasksByProject;
}
