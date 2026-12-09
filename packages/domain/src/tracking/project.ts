import { and, asc, clients, eq, projects, type Transaction } from "@huygen/db";
import { rateValidOn, selectRateHistories, todayInUtc, type ProjectRate } from "./project-rate";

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
  const today = todayInUtc();
  return rows.map(({ id, name, clientId, clientName }) => {
    const history = histories.get(id)!;
    return {
      id,
      name,
      client: { id: clientId, name: clientName },
      hourlyRate: rateValidOn(history, today),
      rates: history.newestFirst,
    };
  });
}
