import { and, eq, inArray, projectRates, type Transaction } from "@huygen/db";
import { isCalendarDate } from "../calendar-date";
import { moneyOf, type Money } from "./project";

export interface ProjectRate {
  hourlyRate: Money;
  startsOn: string;
}

export type RateHistory = { newestFirst: ProjectRate[] };

export function todayInUtc() {
  return new Date().toISOString().slice(0, 10);
}

export function startsOnProblem(startsOn: string) {
  return isCalendarDate(startsOn) ? undefined : "A rate needs a start date, such as 2026-12-04.";
}

export function rateCovering({ newestFirst }: RateHistory, date: string): ProjectRate {
  const earliest = newestFirst.at(-1)!;
  return newestFirst.find((rate) => rate.startsOn <= date) ?? earliest;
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
    .where(and(eq(projectRates.workspaceId, workspaceId), inArray(projectRates.projectId, projectIds)));
  return new Map<string, RateHistory>(
    projectIds.map((projectId) => [
      projectId,
      {
        newestFirst: rows
          .filter((row) => row.projectId === projectId)
          .map(({ startsOn, amount, currency }) => ({ hourlyRate: moneyOf(amount, currency), startsOn }))
          .toSorted((a, b) => b.startsOn.localeCompare(a.startsOn)),
      },
    ]),
  );
}

export async function selectRateHistory(transaction: Transaction, workspaceId: string, projectId: string) {
  return (await selectRateHistories(transaction, workspaceId, [projectId])).get(projectId)!;
}
