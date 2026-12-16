import { createHash } from "node:crypto";
import type { ImportData, ImportedAmount, ImportedClient, ImportedProject, ImportedTask, ImportedTimeEntry } from "../import-data";
import type { CsvRow } from "./csv-rows";
import { readDate, type DateOrder } from "./csv-values";

export interface StagedCsv {
  tool: string;
  rows: CsvRow[];
  dateOrders: DateOrder[];
  person?: string | null;
  dateOrder?: DateOrder | null;
  projectRates?: Record<string, ImportedAmount>;
}

const nonBillableTime = "Non-billable";

function keyOf(name: string) {
  return name.trim().toLowerCase();
}

function distinct<Item>(items: Item[], keyOfItem: (item: Item) => string) {
  const seen = new Map<string, Item>();
  for (const item of items) if (!seen.has(keyOfItem(item))) seen.set(keyOfItem(item), item);
  return [...seen.values()];
}

function sourceIds(tool: string) {
  const id = (...parts: (string | number | boolean | null)[]) => JSON.stringify(parts);
  return {
    client: (row: CsvRow) => id("client", keyOf(row.client)),
    project: (row: CsvRow) => id("project", keyOf(row.client), keyOf(row.project)),
    task: (row: CsvRow) => (row.task === null && row.billable ? null : id("task", keyOf(row.task ?? ""), row.billable)),
    timeEntry: (row: CsvRow, date: string, occurrence: number) => {
      if (row.id !== null) return id("id", keyOf(tool), row.id);
      const fingerprint = [date, keyOf(row.client), keyOf(row.project), keyOf(row.task ?? ""), row.minutes, row.note?.trim() ?? "", row.start];
      return id("fingerprint", createHash("sha256").update(JSON.stringify(fingerprint)).digest("hex"), occurrence);
    },
  };
}

export function peopleOf(rows: CsvRow[]) {
  return [...new Set(rows.flatMap(({ person }) => (person === null ? [] : [person])))];
}

export function rowsImportedBy(rows: CsvRow[], person: string | null) {
  return person === null ? rows : rows.filter((row) => row.person === null || row.person === person);
}

export function currencyClashOf(rows: CsvRow[]) {
  const currenciesOfClient = new Map<string, { client: string; currencies: Set<string> }>();
  for (const { client, currency } of rows) {
    const ofClient = currenciesOfClient.get(keyOf(client)) ?? { client, currencies: new Set<string>() };
    currenciesOfClient.set(keyOf(client), { ...ofClient, currencies: ofClient.currencies.add(currency) });
  }
  const clash = [...currenciesOfClient.values()].find(({ currencies }) => currencies.size > 1);
  if (!clash) return undefined;
  const currencies = new Intl.ListFormat("en", { type: "conjunction" }).format([...clash.currencies]);
  return `The time of ${clash.client} you would import is in ${currencies}. A client's time is in one currency.`;
}

export function csvImportData(staged: StagedCsv): ImportData {
  const ids = sourceIds(staged.tool);
  const people = peopleOf(staged.rows);
  const person = staged.person ?? (people.length === 1 ? people[0]! : null);
  const dateOrder = staged.dateOrder ?? (staged.dateOrders.length === 1 ? staged.dateOrders[0]! : null);
  const rows = rowsImportedBy(staged.rows, person);
  const ready = dateOrder !== null && (people.length <= 1 || person !== null);
  const dateOf = (row: CsvRow) => (dateOrder === null ? null : readDate(row.date, dateOrder));

  const clients = distinct(rows, ids.client).map((row): ImportedClient => ({ sourceId: ids.client(row), name: row.client, currency: row.currency }));

  const tasksWithName = (row: CsvRow) => rows.filter((other) => other.task !== null && row.task !== null && keyOf(other.task) === keyOf(row.task));
  const tasks = distinct(
    rows.filter((row) => ids.task(row) !== null),
    (row) => ids.task(row)!,
  ).map((row): ImportedTask => {
    const split = tasksWithName(row).some((other) => other.billable !== row.billable);
    const name = row.task === null ? nonBillableTime : split && !row.billable ? `${row.task} (non-billable)` : row.task;
    return { sourceId: ids.task(row)!, name, billable: row.billable };
  });

  const projects = distinct(rows, ids.project).map((first): ImportedProject => {
    const sourceId = ids.project(first);
    const rated = rows
      .filter((row) => ids.project(row) === sourceId && row.billable && row.hourlyRate !== null)
      .toSorted((a, b) => (dateOf(a) ?? "").localeCompare(dateOf(b) ?? ""));
    const fileRate = rated.at(-1)?.hourlyRate ?? null;
    const hourlyRate = fileRate ?? staged.projectRates?.[sourceId] ?? null;
    const asked = fileRate === null && rows.some((row) => ids.project(row) === sourceId && row.billable);
    return {
      sourceId,
      clientSourceId: ids.client(first),
      name: first.project,
      hourlyRate,
      billing: asked && hourlyRate === null ? "without_rate" : "hourly",
      ...(asked && { hourlyRateAsked: true }),
    };
  });
  const projectOf = new Map(projects.map((project) => [project.sourceId, project]));

  const occurrences = new Map<string, number>();
  const timeEntries = ready
    ? distinct(
        rows.map((row): ImportedTimeEntry => {
          const date = dateOf(row)!;
          const key = ids.timeEntry(row, date, 0);
          const occurrence = occurrences.get(key) ?? 0;
          occurrences.set(key, occurrence + 1);
          const projectRate = projectOf.get(ids.project(row))!.hourlyRate;
          const zero = { amount: 0, currency: row.currency };
          return {
            sourceId: row.id === null ? ids.timeEntry(row, date, occurrence) : key,
            projectSourceId: ids.project(row),
            taskSourceId: ids.task(row),
            date,
            minutes: row.minutes,
            note: row.note,
            hourlyRate: row.billable ? (row.hourlyRate ?? projectRate ?? zero) : zero,
            ...(row.invoiced && { invoiced: row.invoiced }),
          };
        }),
        ({ sourceId }) => sourceId,
      )
    : [];

  return {
    tool: staged.tool,
    people: people.map((name) => ({ sourceId: name, name })),
    ...(person !== null && { person }),
    dateOrderChoice: staged.dateOrders.length > 1 ? { choices: staged.dateOrders, chosen: dateOrder } : null,
    clients,
    projects,
    tasks,
    timeEntries,
  };
}
