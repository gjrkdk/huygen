import {
  and,
  desc,
  eq,
  gte,
  inArray,
  lte,
  or,
  referenceRateFetches,
  referenceRates,
  sql,
  type Database,
} from "@huygen/db";
import { minorUnitDigits } from "./minor-units";

export interface PublishedDay {
  date: string;
  perEuro: Record<string, string>;
}

export type FetchReferenceRates = () => Promise<PublishedDay[]>;

export interface ExchangeRateRequest {
  from: string;
  to: string;
  date: string;
}

export interface ExchangeRate extends ExchangeRateRequest {
  source: "ecb";
  perEuro: { from: string; to: string };
}

interface EcbHistory {
  days: PublishedDay[];
  firstDay: string;
  lastDay: string;
}

const euro = "EUR";
const daysClosedFromGoodFridayToEasterMonday = 4;

export async function exchangeRate(
  database: Database,
  fetchReferenceRates: FetchReferenceRates,
  request: ExchangeRateRequest,
): Promise<ExchangeRate | null> {
  if (request.from === request.to) return { ...request, source: "ecb", perEuro: { from: "1", to: "1" } };
  if (await storedRatesAnswer(database, request.date)) return storedRate(database, request);
  const history = await ecbHistoryOrNull(fetchReferenceRates);
  if (!history) return null;
  await storeHistory(database, history);
  return history.firstDay <= request.date ? storedRate(database, request) : null;
}

async function storedRatesAnswer(database: Database, date: string) {
  const { firstDay, lastDay, createdAt } = referenceRateFetches;
  const askedAfter = sql`${date}::date < (${createdAt} at time zone 'UTC')::date`;
  const withinPause = sql`${date}::date <= ${lastDay} + ${daysClosedFromGoodFridayToEasterMonday}::integer`;
  const [covering] = await database
    .select({ id: referenceRateFetches.id })
    .from(referenceRateFetches)
    .where(and(lte(firstDay, date), or(gte(lastDay, date), and(withinPause, askedAfter))))
    .limit(1);
  return covering !== undefined;
}

async function ecbHistoryOrNull(fetchReferenceRates: FetchReferenceRates): Promise<EcbHistory | null> {
  try {
    const days = await fetchReferenceRates();
    const dates = days.map((day) => day.date).sort();
    return dates.length > 0 ? { days, firstDay: dates[0]!, lastDay: dates.at(-1)! } : null;
  } catch {
    return null;
  }
}

async function storeHistory(database: Database, { days, firstDay, lastDay }: EcbHistory) {
  const rows = days.flatMap(({ date, perEuro }) =>
    Object.entries(perEuro).map(([currency, rate]) => ({ currency, publishedOn: date, perEuro: rate })),
  );
  await database.transaction(async (transaction) => {
    if (rows.length > 0) await transaction.insert(referenceRates).values(rows).onConflictDoNothing();
    await transaction.insert(referenceRateFetches).values({ firstDay, lastDay });
  });
}

async function storedRate(database: Database, { from, to, date }: ExchangeRateRequest): Promise<ExchangeRate | null> {
  const [lastPublished] = await database
    .select({ day: referenceRates.publishedOn })
    .from(referenceRates)
    .where(lte(referenceRates.publishedOn, date))
    .orderBy(desc(referenceRates.publishedOn))
    .limit(1);
  if (!lastPublished) return null;
  const rows = await database
    .select({ currency: referenceRates.currency, perEuro: referenceRates.perEuro })
    .from(referenceRates)
    .where(and(eq(referenceRates.publishedOn, lastPublished.day), inArray(referenceRates.currency, [from, to])));
  const rates = new Map([[euro, "1"], ...rows.map((row) => [row.currency, row.perEuro] as const)]);
  const fromPerEuro = rates.get(from);
  const toPerEuro = rates.get(to);
  if (!fromPerEuro || !toPerEuro) return null;
  return { from, to, date: lastPublished.day, source: "ecb", perEuro: { from: fromPerEuro, to: toPerEuro } };
}

export function convertAmount(amount: number, { from, to, perEuro }: ExchangeRate) {
  const source = decimal(perEuro.from);
  const target = decimal(perEuro.to);
  const numerator = BigInt(amount) * target.digits * 10n ** (source.scale + BigInt(minorUnitDigits(to)));
  const denominator = source.digits * 10n ** (target.scale + BigInt(minorUnitDigits(from)));
  return Number(roundedHalfUp(numerator, denominator));
}

function decimal(text: string) {
  const [whole, fraction = ""] = text.split(".");
  return { digits: BigInt(whole! + fraction), scale: BigInt(fraction.length) };
}

function roundedHalfUp(numerator: bigint, denominator: bigint) {
  const sign = numerator < 0n ? -1n : 1n;
  return (sign * (2n * sign * numerator + denominator)) / (2n * denominator);
}
