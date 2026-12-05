import { and, asc, clients, eq, projects, type Transaction } from "@huygen/db";
import { InvalidProject } from "./invalid-project";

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
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string) {
  return uuid.test(value);
}

export function validatedHourlyRate(rate: Money): Money {
  if (!Number.isSafeInteger(rate.amount)) throw new InvalidProject("An hourly rate is a whole number of cents.");
  if (rate.amount < 0) throw new InvalidProject("An hourly rate cannot be negative.");
  if (!currencies.includes(rate.currency)) throw new InvalidProject("An hourly rate is in euros (EUR).");
  return { amount: rate.amount, currency: rate.currency };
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
      amount: projects.hourlyRateAmount,
      currency: projects.hourlyRateCurrency,
    })
    .from(projects)
    .innerJoin(clients, and(eq(clients.workspaceId, projects.workspaceId), eq(clients.id, projects.clientId)))
    .where(and(eq(projects.workspaceId, workspaceId), projectId === undefined ? undefined : eq(projects.id, projectId)))
    .orderBy(asc(projects.name), asc(projects.createdAt));
  return rows.map(({ id, name, clientId, clientName, amount, currency }) => ({
    id,
    name,
    client: { id: clientId, name: clientName },
    hourlyRate: { amount, currency: currency as Money["currency"] },
  }));
}
