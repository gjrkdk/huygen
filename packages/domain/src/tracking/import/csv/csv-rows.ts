import { isCurrency, minorUnitsFrom } from "../../../currency";
import { InvalidInput } from "../../../invalid-input";
import type { ImportedAmount } from "../import-data";
import { dateOrders, dateOrdersOf, readDuration, readTime, readYesOrNo, type DateOrder } from "./csv-values";

export const csvFields = [
  "date",
  "client",
  "project",
  "task",
  "person",
  "duration",
  "start",
  "end",
  "note",
  "billable",
  "rate",
  "amount",
  "currency",
  "invoiced",
  "id",
] as const;

export type CsvField = (typeof csvFields)[number];

export type CsvMapping = Partial<Record<CsvField, string | undefined>>;

export interface CsvRow {
  id: string | null;
  date: string;
  client: string;
  project: string;
  task: string | null;
  person: string | null;
  minutes: number;
  start: number | null;
  note: string | null;
  billable: boolean;
  hourlyRate: ImportedAmount | null;
  currency: string;
  invoiced: { number: string | null } | null;
}

const longestDayInMinutes = 24 * 60;
const noClient = "No client";
const noProject = "No project";

function mappingProblems(columns: string[], mapping: CsvMapping) {
  const problems: Partial<Record<CsvField, string>> = {};
  for (const field of csvFields) {
    const column = mapping[field];
    if (column !== undefined && !columns.includes(column.trim())) problems[field] = `The file has no column "${column}".`;
  }
  if (!mapping.date) problems.date = "Choose the column with the date.";
  if (!mapping.project) problems.project = "Choose the column with the project.";
  if (!mapping.duration && !(mapping.start && mapping.end)) {
    problems.duration = "Choose the column with the duration, or the columns with the start and the end.";
  }
  return problems;
}

function invoicedOf(value: string) {
  const said = readYesOrNo(value);
  if (value === "" || said === false) return null;
  if (said === true) return { number: null };
  return /\d/.test(value) ? { number: value } : undefined;
}

export interface CsvRead {
  rows: CsvRow[];
  dateOrders: DateOrder[];
}

export function readCsvRows(columns: string[], records: string[][], mapping: CsvMapping, defaultCurrency: string): CsvRead {
  const mappingProblem = mappingProblems(columns, mapping);
  if (Object.keys(mappingProblem).length > 0) throw new InvalidInput<CsvField>(mappingProblem);
  const problems: Partial<Record<CsvField, string>> = {};
  const fail = (field: CsvField, row: number, message: string) => {
    problems[field] ??= `Row ${row} ${message}`;
  };
  const indexOf = Object.fromEntries(csvFields.map((field) => [field, mapping[field] ? columns.indexOf(mapping[field].trim()) : -1]));
  let orders: DateOrder[] = [...dateOrders];
  const currenciesOfClient = new Map<string, { person: string | null; currency: string }[]>();
  const rows = records.flatMap((record, index): CsvRow[] => {
    const row = index + 2;
    const cell = (field: CsvField) => (indexOf[field]! >= 0 ? (record[indexOf[field]!] ?? "").trim() : "");
    const optional = (field: CsvField) => cell(field) || null;

    const date = cell("date");
    const ordersOfRow = dateOrdersOf(date);
    if (ordersOfRow.length === 0) fail("date", row, `has a date Huygen cannot read: "${date}".`);
    else orders = orders.filter((order) => ordersOfRow.includes(order));

    const start = cell("start") ? readTime(cell("start")) : null;
    const end = cell("end") ? readTime(cell("end")) : null;
    if (cell("start") && start === null) fail("start", row, `has a start Huygen cannot read: "${cell("start")}".`);
    if (cell("end") && end === null) fail("end", row, `has an end Huygen cannot read: "${cell("end")}".`);
    const duration = cell("duration") ? readDuration(cell("duration")) : null;
    if (cell("duration") && duration === null) fail("duration", row, `has a duration Huygen cannot read: "${cell("duration")}".`);
    const minutes = duration ?? (start !== null && end !== null ? (end - start + longestDayInMinutes) % longestDayInMinutes : 0);

    const currency = (cell("currency") || defaultCurrency).toUpperCase();
    if (!isCurrency(currency)) fail("currency", row, `has a currency Huygen cannot use: "${cell("currency")}".`);
    const client = cell("client") || noClient;
    const person = optional("person");
    const ofClient = currenciesOfClient.get(client.toLowerCase()) ?? [];
    const importedTogether = ofClient.find((other) => other.currency !== currency && (other.person === null || person === null || other.person === person));
    if (importedTogether) {
      fail(
        "currency",
        row,
        `is in ${currency}, but other rows of ${client} that can be imported with it are in ${importedTogether.currency}. A client's time is in one currency.`,
      );
    }
    if (!ofClient.some((other) => other.person === person && other.currency === currency)) {
      currenciesOfClient.set(client.toLowerCase(), [...ofClient, { person, currency }]);
    }

    const billable = cell("billable") ? readYesOrNo(cell("billable")) : true;
    if (billable === null) fail("billable", row, `has a billable value Huygen cannot read: "${cell("billable")}". Use yes or no.`);

    const rate = cell("rate") ? minorUnitsFrom(cell("rate"), currency) : undefined;
    if (cell("rate") && (rate === undefined || rate < 0)) fail("rate", row, `has an hourly rate Huygen cannot read: "${cell("rate")}".`);
    const amount = cell("amount") ? minorUnitsFrom(cell("amount"), currency) : undefined;
    if (cell("amount") && (amount === undefined || amount < 0)) fail("amount", row, `has an amount Huygen cannot read: "${cell("amount")}".`);
    const rateFromAmount = amount !== undefined && minutes > 0 ? Math.round((amount * 60) / minutes) : undefined;
    const hourlyRate = rate ?? rateFromAmount;
    const invoiced = invoicedOf(cell("invoiced"));
    if (invoiced === undefined) {
      fail("invoiced", row, `has an invoiced value Huygen cannot read: "${cell("invoiced")}". Use yes, no or the invoice number.`);
    }

    if (minutes < 1 || minutes > longestDayInMinutes) return [];
    return [
      {
        id: optional("id"),
        date,
        client,
        project: cell("project") || noProject,
        task: optional("task"),
        person,
        minutes,
        start,
        note: optional("note"),
        billable: billable ?? true,
        hourlyRate: hourlyRate === undefined ? null : { amount: hourlyRate, currency },
        currency,
        invoiced: invoiced ?? null,
      },
    ];
  });
  if (!problems.date && orders.length === 0 && rows.length > 0) problems.date = "The dates in the file are not all written in the same order.";
  if (Object.keys(problems).length > 0) throw new InvalidInput<CsvField>(problems);
  return { rows, dateOrders: orders };
}
