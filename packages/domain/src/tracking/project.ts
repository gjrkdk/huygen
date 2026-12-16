import { todayInUtc } from "../calendar-date";
import { currencyProblem, isCurrency, type Currency } from "../currency";
import { and, asc, clients, desc, eq, inArray, projectMemberRates, projects, projectTasks, taskRates, tasks, users, type BillingMode, type Transaction } from "@huygen/db";
import { displayName } from "../identity/display-name";
import { rateCovering, selectRates, type DatedRate, type MemberRateOnProject, type TaskRate } from "./project-rate";
import { taskColumns, type Task } from "./task";

export interface Money {
  amount: number;
  currency: Currency;
}

export interface Project {
  id: string;
  name: string;
  client: { id: string; name: string };
  billingMode: BillingMode;
  hourlyRate: Money;
  rates: DatedRate[];
  taskRates: TaskRate[];
  memberRates: MemberRateOnProject[];
  tasks: Task[];
}

export type ProjectWithoutRates = Omit<Project, "billingMode" | "hourlyRate" | "rates" | "taskRates" | "memberRates">;

export type ListedProject = Project | ProjectWithoutRates;

export function projectWithoutRates({ id, name, client, tasks }: Project): ProjectWithoutRates {
  return { id, name, client, tasks };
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
  if (!Number.isSafeInteger(rate.amount)) return "An hourly rate is a whole number in the smallest unit of its currency, such as cents.";
  if (rate.amount < 0) return "An hourly rate cannot be negative.";
  if (!isCurrency(rate.currency)) return currencyProblem;
  return undefined;
}

export function clientCurrencyProblem(rate: Money, clientCurrency: string) {
  return rate.currency === clientCurrency ? undefined : `An hourly rate is in the client's currency, ${clientCurrency}.`;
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
      billingMode: projects.billingMode,
      clientId: clients.id,
      clientName: clients.name,
    })
    .from(projects)
    .innerJoin(clients, and(eq(clients.workspaceId, projects.workspaceId), eq(clients.id, projects.clientId)))
    .where(and(eq(projects.workspaceId, workspaceId), projectId === undefined ? undefined : eq(projects.id, projectId)))
    .orderBy(asc(projects.name), asc(projects.createdAt));
  const ratesByProject = await selectRates(
    transaction,
    workspaceId,
    rows.map((row) => row.id),
  );
  const tasksByProject = await selectTasksByProject(transaction, workspaceId, projectId);
  const taskRatesByProject = await selectTaskRatesByProject(
    transaction,
    workspaceId,
    rows.map((row) => row.id),
  );
  const memberRatesByProject = await selectMemberRatesByProject(
    transaction,
    workspaceId,
    rows.map((row) => row.id),
  );
  const today = todayInUtc();
  return rows.map(({ id, name, billingMode, clientId, clientName }) => {
    const rates = ratesByProject.get(id)!;
    return {
      id,
      name,
      client: { id: clientId, name: clientName },
      billingMode,
      hourlyRate: rateCovering(rates.project, today).hourlyRate,
      rates: rates.project.newestFirst,
      taskRates: taskRatesByProject.get(id) ?? [],
      memberRates: memberRatesByProject.get(id) ?? [],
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

async function selectTaskRatesByProject(transaction: Transaction, workspaceId: string, projectIds: string[]) {
  const rows = await transaction
    .select({
      projectId: taskRates.projectId,
      taskId: tasks.id,
      taskName: tasks.name,
      startsOn: taskRates.startsOn,
      amount: taskRates.hourlyRateAmount,
      currency: taskRates.hourlyRateCurrency,
    })
    .from(taskRates)
    .innerJoin(tasks, and(eq(tasks.workspaceId, taskRates.workspaceId), eq(tasks.id, taskRates.taskId)))
    .where(and(eq(taskRates.workspaceId, workspaceId), inArray(taskRates.projectId, projectIds)))
    .orderBy(desc(taskRates.startsOn), asc(tasks.name), asc(tasks.createdAt));
  const ratesByProject = new Map<string, TaskRate[]>();
  for (const { projectId, taskId, taskName, startsOn, amount, currency } of rows) {
    const rate = { task: { id: taskId, name: taskName }, hourlyRate: moneyOf(amount, currency), startsOn };
    ratesByProject.set(projectId, [...(ratesByProject.get(projectId) ?? []), rate]);
  }
  return ratesByProject;
}

async function selectMemberRatesByProject(transaction: Transaction, workspaceId: string, projectIds: string[]) {
  const rows = await transaction
    .select({
      projectId: projectMemberRates.projectId,
      userId: users.id,
      name: displayName,
      startsOn: projectMemberRates.startsOn,
      amount: projectMemberRates.hourlyRateAmount,
      currency: projectMemberRates.hourlyRateCurrency,
    })
    .from(projectMemberRates)
    .innerJoin(users, eq(users.id, projectMemberRates.userId))
    .where(and(eq(projectMemberRates.workspaceId, workspaceId), inArray(projectMemberRates.projectId, projectIds)))
    .orderBy(desc(projectMemberRates.startsOn), asc(displayName), asc(users.id));
  const ratesByProject = new Map<string, MemberRateOnProject[]>();
  for (const { projectId, userId, name, startsOn, amount, currency } of rows) {
    const rate = { person: { id: userId, name }, hourlyRate: moneyOf(amount, currency), startsOn };
    ratesByProject.set(projectId, [...(ratesByProject.get(projectId) ?? []), rate]);
  }
  return ratesByProject;
}
