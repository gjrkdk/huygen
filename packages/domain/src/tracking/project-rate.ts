import { and, asc, eq, inArray, projectRates, type Transaction } from "@huygen/db";
import type { Money } from "./project";

export interface ProjectRate {
  hourlyRate: Money;
  startsOn: string;
}

export interface RateHistory {
  newestFirst: ProjectRate[];
  firstAdded: ProjectRate;
}

export function todayInUtc() {
  return new Date().toISOString().slice(0, 10);
}

export function rateCovering({ newestFirst, firstAdded }: RateHistory, date: string): ProjectRate {
  return newestFirst.find((rate) => rate.startsOn <= date) ?? firstAdded;
}

export function rateValidOn(history: RateHistory, date: string): Money {
  return rateCovering(history, date).hourlyRate;
}

export async function selectRateHistories(transaction: Transaction, workspaceId: string, projectIds: string[]) {
  const rows = await transaction
    .select({
      projectId: projectRates.projectId,
      startsOn: projectRates.startsOn,
      amount: projectRates.hourlyRateAmount,
      currency: projectRates.hourlyRateCurrency,
    })
    .from(projectRates)
    .where(and(eq(projectRates.workspaceId, workspaceId), inArray(projectRates.projectId, projectIds)))
    .orderBy(asc(projectRates.createdAt), asc(projectRates.startsOn));
  return new Map<string, RateHistory>(
    projectIds.map((projectId) => {
      const rates = rows
        .filter((row) => row.projectId === projectId)
        .map(({ startsOn, amount, currency }) => ({
          hourlyRate: { amount, currency: currency as Money["currency"] },
          startsOn,
        }));
      return [
        projectId,
        {
          newestFirst: rates.toSorted((a, b) => b.startsOn.localeCompare(a.startsOn)),
          firstAdded: rates[0]!,
        },
      ];
    }),
  );
}

export async function selectRateHistory(transaction: Transaction, workspaceId: string, projectId: string) {
  return (await selectRateHistories(transaction, workspaceId, [projectId])).get(projectId)!;
}
