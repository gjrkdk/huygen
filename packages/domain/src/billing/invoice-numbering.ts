import { and, eq, inWorkspace, ne, invoiceNumbering, invoices, invoiceNumberSeries, sql, type Database, type Transaction } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { todayInUtc } from "../calendar-date";
import { rejectInvalid } from "../invalid-input";
import { validatedToday } from "./invoice-dates";
import { refuseUnlessAdmin } from "../identity/admins-only";

const firstNumber = 1;
const numberWidth = 4;

interface Series {
  key: string;
  numbered: (number: number) => string;
}

function seriesOf(prefix: string | null, invoiceDate: string): Series {
  if (prefix === null) {
    const year = invoiceDate.slice(0, 4);
    return { key: year, numbered: (number) => `${year}-${padded(number)}` };
  }
  return { key: prefix, numbered: (number) => `${prefix}${padded(number)}` };
}

function padded(number: number) {
  return String(number).padStart(numberWidth, "0");
}

async function prefixOf(transaction: Transaction, workspaceId: string) {
  const [setting] = await transaction
    .select({ prefix: invoiceNumbering.prefix })
    .from(invoiceNumbering)
    .where(eq(invoiceNumbering.workspaceId, workspaceId));
  return setting?.prefix ?? null;
}

function theSeries(workspaceId: string, { key }: Series) {
  return and(eq(invoiceNumberSeries.workspaceId, workspaceId), eq(invoiceNumberSeries.key, key));
}

async function nextNumberOf(transaction: Transaction, workspaceId: string, series: Series) {
  const [row] = await transaction
    .select({ nextNumber: invoiceNumberSeries.nextNumber })
    .from(invoiceNumberSeries)
    .where(theSeries(workspaceId, series));
  return row?.nextNumber ?? firstNumber;
}

async function numberingOf(transaction: Transaction, workspaceId: string, today: string) {
  const prefix = await prefixOf(transaction, workspaceId);
  const series = seriesOf(prefix, today);
  const nextNumber = await nextNumberOf(transaction, workspaceId, series);
  return { prefix, nextNumber, nextInvoiceNumber: series.numbered(nextNumber) };
}

export async function getInvoiceNumbering(database: Database, actor: Actor, today = todayInUtc()) {
  refuseUnlessAdmin(actor, "settings");
  validatedToday(today);
  return inWorkspace(database, actor.workspaceId, (transaction) => numberingOf(transaction, actor.workspaceId, today));
}

export async function nextInvoiceNumber(transaction: Transaction, workspaceId: string, invoiceDate: string) {
  return (await numberingOf(transaction, workspaceId, invoiceDate)).nextInvoiceNumber;
}

export async function takeNextInvoiceNumber(transaction: Transaction, workspaceId: string, invoiceDate: string) {
  const series = seriesOf(await prefixOf(transaction, workspaceId), invoiceDate);
  const { nextNumber, lastUsedNumber } = invoiceNumberSeries;
  const [taken] = await transaction
    .insert(invoiceNumberSeries)
    .values({ workspaceId, key: series.key, nextNumber: firstNumber + 1, lastUsedNumber: firstNumber })
    .onConflictDoUpdate({
      target: [invoiceNumberSeries.workspaceId, invoiceNumberSeries.key],
      set: { lastUsedNumber: sql`${nextNumber}`, nextNumber: sql`${nextNumber} + 1` },
    })
    .returning({ number: lastUsedNumber });
  return series.numbered(taken!.number);
}

export async function lastInvoiceOfSeries(transaction: Transaction, workspaceId: string, invoiceDate: string) {
  const series = seriesOf(await prefixOf(transaction, workspaceId), invoiceDate);
  const [used] = await transaction
    .select({ lastUsedNumber: invoiceNumberSeries.lastUsedNumber })
    .from(invoiceNumberSeries)
    .where(theSeries(workspaceId, series));
  if (!used || used.lastUsedNumber < firstNumber) return undefined;
  const number = series.numbered(used.lastUsedNumber);
  const [last] = await transaction
    .select({ number: invoices.number, invoiceDate: invoices.invoiceDate })
    .from(invoices)
    .where(and(eq(invoices.workspaceId, workspaceId), eq(invoices.number, number)));
  return last && last.number !== null && last.invoiceDate !== null
    ? { number: last.number, invoiceDate: last.invoiceDate }
    : undefined;
}

async function setNextNumber(transaction: Transaction, workspaceId: string, series: Series, nextNumber: number) {
  await transaction.insert(invoiceNumberSeries).values({ workspaceId, key: series.key, nextNumber }).onConflictDoNothing();
  const [locked] = await transaction
    .select({ lastUsedNumber: invoiceNumberSeries.lastUsedNumber })
    .from(invoiceNumberSeries)
    .where(theSeries(workspaceId, series))
    .for("update");
  const { lastUsedNumber } = locked!;
  rejectInvalid({
    nextNumber:
      nextNumber > lastUsedNumber
        ? undefined
        : `Invoice ${series.numbered(lastUsedNumber)} is already used. Choose a next number above ${lastUsedNumber}.`,
  });
  await transaction.update(invoiceNumberSeries).set({ nextNumber }).where(theSeries(workspaceId, series));
}

export interface InvoiceNumberingInput {
  prefix: string | null;
  nextNumber?: number | undefined;
}

const prefixPattern = /^(?=.*[A-Za-z])[A-Za-z0-9./_-]{0,19}[A-Za-z./_-]$/;
const largestNumber = 999_999_999;

const prefixProblem =
  "Enter a prefix of up to 20 letters, digits and the signs - / . _ with at least one letter, not ending in a digit.";
const nextNumberProblem = `Enter a whole number from 1 to ${largestNumber}.`;

function validated(input: InvoiceNumberingInput) {
  const { prefix, nextNumber } = input;
  rejectInvalid({
    prefix: prefix === null || prefixPattern.test(prefix) ? undefined : prefixProblem,
    nextNumber:
      nextNumber === undefined || (Number.isInteger(nextNumber) && nextNumber >= firstNumber && nextNumber <= largestNumber)
        ? undefined
        : nextNumberProblem,
  });
  return input;
}

export async function setInvoiceNumbering(transaction: Transaction, actor: Actor, input: InvoiceNumberingInput, today: string) {
  refuseUnlessAdmin(actor, "settings");
  const { prefix, nextNumber } = validated(input);
  const { workspaceId } = actor;
  const before = await numberingOf(transaction, workspaceId, today);
  await transaction
    .insert(invoiceNumbering)
    .values({ workspaceId, prefix })
    .onConflictDoUpdate({ target: invoiceNumbering.workspaceId, set: { prefix } });
  if (nextNumber !== undefined) await setNextNumber(transaction, workspaceId, seriesOf(prefix, today), nextNumber);
  const after = await numberingOf(transaction, workspaceId, today);
  if (before.prefix === after.prefix && before.nextNumber === after.nextNumber) return after;
  await recordAudit(transaction, actor, {
    action: "workspace.invoice_numbering_changed",
    subjectId: workspaceId,
    before,
    after,
  });
  return after;
}

export async function changeInvoiceNumbering(
  database: Database,
  actor: Actor,
  input: InvoiceNumberingInput,
  today = todayInUtc(),
) {
  validatedToday(today);
  return inWorkspace(database, actor.workspaceId, (transaction) => setInvoiceNumbering(transaction, actor, input, today));
}

export async function invoiceNumberingIsDefault(transaction: Transaction, workspaceId: string) {
  if ((await prefixOf(transaction, workspaceId)) !== null) return false;
  const [moved] = await transaction
    .select({ key: invoiceNumberSeries.key })
    .from(invoiceNumberSeries)
    .where(and(eq(invoiceNumberSeries.workspaceId, workspaceId), ne(invoiceNumberSeries.nextNumber, firstNumber)))
    .limit(1);
  return moved === undefined;
}

export interface NumberingSuggestion {
  highestNumber: string;
  prefix: string | null;
  nextNumber: number;
}

export function numberingAfter(invoiceNumbers: string[]): NumberingSuggestion | null {
  const numbered = invoiceNumbers.flatMap((invoiceNumber) => {
    const [, prefix, digits] = /^(.*?)(\d+)$/.exec(invoiceNumber.trim()) ?? [];
    const number = Number(digits);
    if (digits === undefined || number >= largestNumber) return [];
    return [{ highestNumber: invoiceNumber, prefix: prefixPattern.test(prefix!) ? prefix! : null, nextNumber: number + 1 }];
  });
  return numbered.reduce<NumberingSuggestion | null>((highest, next) => (highest && highest.nextNumber >= next.nextNumber ? highest : next), null);
}
