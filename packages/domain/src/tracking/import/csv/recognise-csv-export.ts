import type { CsvField, CsvMapping } from "./csv-rows";

export interface RecognisedExport {
  tool: string;
  mapping: CsvMapping;
}

interface KnownExport {
  tool: string;
  isExportOf: (headers: Set<string>) => boolean;
  columns: Partial<Record<CsvField, string>>;
}

const knownExports: KnownExport[] = [
  {
    tool: "Harvest",
    isExportOf: (headers) => ["hours", "billable?", "invoiced?", "first name"].every((header) => headers.has(header)),
    columns: {
      date: "date",
      client: "client",
      project: "project",
      task: "task",
      duration: "hours",
      note: "notes",
      billable: "billable?",
      rate: "billable rate",
      currency: "currency",
      invoiced: "invoiced?",
    },
  },
  {
    tool: "Toggl",
    isExportOf: (headers) => ["start date", "start time", "duration", "billable", "user"].every((header) => headers.has(header)),
    columns: {
      date: "start date",
      client: "client",
      project: "project",
      task: "task",
      person: "user",
      duration: "duration",
      start: "start time",
      end: "end time",
      note: "description",
      billable: "billable",
    },
  },
  {
    tool: "Clockify",
    isExportOf: (headers) => headers.has("start date") && headers.has("duration (decimal)") && headers.has("billable"),
    columns: {
      date: "start date",
      client: "client",
      project: "project",
      task: "task",
      person: "user",
      duration: "duration (decimal)",
      start: "start time",
      end: "end time",
      note: "description",
      billable: "billable",
    },
  },
  {
    tool: "Kimai",
    isExportOf: (headers) => ["customer", "activity", "from", "to", "exported"].every((header) => headers.has(header)),
    columns: {
      date: "date",
      client: "customer",
      project: "project",
      task: "activity",
      person: "user",
      start: "from",
      end: "to",
      note: "description",
      invoiced: "exported",
    },
  },
];

export function recogniseExport(columns: string[]): RecognisedExport | null {
  const columnOf = new Map(columns.map((column) => [column.toLowerCase(), column]));
  const known = knownExports.find(({ isExportOf }) => isExportOf(new Set(columnOf.keys())));
  if (!known) return null;
  const mapping = Object.fromEntries(
    Object.entries(known.columns).flatMap(([field, header]) => (columnOf.has(header) ? [[field, columnOf.get(header)!]] : [])),
  );
  return { tool: known.tool, mapping };
}
