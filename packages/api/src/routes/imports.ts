import { createRoute, z } from "@hono/zod-openapi";
import {
  changeImport,
  confirmImport,
  csvFields,
  dateOrders,
  readImportColumns,
  stageCsvImport,
  getImportPreview,
  importOutcomes,
  importSources,
  importWarnings,
  listImports,
  stageHarvestImport,
  undoImport,
  type Database,
  type FetchHarvest,
  type ImportPreview as PreviewOfImport,
} from "@huygen/domain";
import { createRouter } from "../router";
import { Currency, freePlanLimit, invalidInput, json, Money, Problem, unauthenticated, forbidden } from "../schemas";
import { InvoiceNumberingInput } from "./workspace";

const ImportSource = z.enum(importSources).openapi("ImportSource", { description: "Where an import comes from", example: "harvest" });

const outcome = z.enum(importOutcomes).openapi("ImportOutcome", {
  description:
    "new: the import creates it; matched: a record with the same name, ignoring case and surrounding spaces, already exists and is used without being changed; imported_before: an earlier import created it, so it is skipped",
});

const DateOrder = z.enum(dateOrders).openapi("DateOrder", {
  description: "How a file writes its dates: year_month_day such as 2026-03-04, day_month_year such as 04/03/2026, month_day_year such as 03/04/2026",
  example: "day_month_year",
});

const Counts = z.object({ new: z.int(), matched: z.int(), importedBefore: z.int() });

const ImportPerson = z
  .object({ sourceId: z.string().openapi({ example: "7" }), name: z.string().openapi({ example: "Robin de Vries" }) })
  .openapi("ImportPerson");

const ImportWarning = z
  .object({
    kind: z.enum(importWarnings).openapi({
      description:
        "fixed_fee: a fixed fee project, whose time comes over at rate 0; without_rate: a project without an hourly rate, whose time comes over at rate 0; running_timer: a running timer, which is skipped",
    }),
    projectName: z.string().openapi({ example: "Website" }),
    clientName: z.string().openapi({ example: "Acme" }),
  })
  .openapi("ImportWarning");

const ImportCounts = z
  .object({
    clients: Counts,
    projects: Counts,
    tasks: Counts,
    timeEntries: z.object({ new: z.int(), importedBefore: z.int() }),
  })
  .openapi("ImportCounts");

const ImportPreview = z
  .object({
    id: z.uuid(),
    source: ImportSource,
    tool: z.string().openapi({ description: "The tool the time comes from, the name time invoiced there is shown with", example: "Toggl" }),
    stagedAt: z.iso.datetime(),
    expiresAt: z.iso.datetime().openapi({ description: "When the staged import is discarded unless it is confirmed" }),
    counts: ImportCounts,
    clients: z.array(z.object({ name: z.string().openapi({ example: "Acme" }), outcome })),
    projects: z.array(
      z.object({ name: z.string().openapi({ example: "Website" }), clientName: z.string().openapi({ example: "Acme" }), outcome }),
    ),
    tasks: z.array(z.object({ name: z.string().openapi({ example: "Design" }), outcome })),
    people: z
      .array(ImportPerson)
      .openapi({ description: "The people whose time the source holds; with more than one the user picks themself, and only that person's time comes over" }),
    person: z.string().nullable().openapi({ description: "The sourceId of the person whose time is imported", example: "7" }),
    billingSettingsHidden: z.boolean().openapi({
      description:
        "The source did not show how its projects bill, as Harvest does not for a token without admin rights: projects get the user's own rate and the task rates of their assignments, and fixed fee projects cannot be recognised",
    }),
    dateOrder: z
      .object({ choices: z.array(DateOrder), chosen: DateOrder.nullable() })
      .nullable()
      .openapi({
        description:
          "For a file whose dates can be read in more than one order, such as 03/04/2026: the orders they fit and the one the user chose. Until the user chooses, the preview holds no time entries and confirming is refused. Otherwise null",
      }),
    projectRates: z
      .array(
        z.object({
          project: z.string().openapi({ description: "The project's id in the staged import, to enter its rate with" }),
          projectName: z.string().openapi({ example: "Website" }),
          clientName: z.string().openapi({ example: "Acme" }),
          currency: Currency.openapi({ description: "The currency of the project's client, which the rate is in", example: "EUR" }),
          hourlyRate: Money.nullable().openapi({ description: "The rate the user entered, or null; without one the project's time comes over at rate 0" }),
        }),
      )
      .openapi({ description: "The projects of a file without a rate or an amount for them, whose hourly rate the user enters in the preview" }),
    warnings: z.array(ImportWarning),
    invoiceNumbering: z
      .object({
        highestNumber: z.string().openapi({ description: "The highest invoice number in the source", example: "INV-0042" }),
        prefix: z.string().nullable().openapi({
          description: "The suggested prefix: the one of the highest number, or null to number per year when Huygen cannot use it",
          example: "INV-",
        }),
        nextNumber: z.int().openapi({ description: "The suggested number of Huygen's next finalised invoice", example: 43 }),
      })
      .nullable()
      .openapi({
        description:
          "A suggestion to continue Huygen's invoice numbering after the source, only for a workspace without finalised invoices whose numbering is still Huygen's default (no prefix, no next number set) and a source with invoice numbers; otherwise null",
      }),
  })
  .openapi("ImportPreview", {
    description:
      "What confirming a staged import writes, worked out again from the staged data each time it is shown. A project matches within its client.",
  });

const ImportChange = z
  .object({
    person: z.string().optional().openapi({ description: "The sourceId of one of the preview's people", example: "7" }),
    dateOrder: DateOrder.optional().openapi({ description: "One of the preview's dateOrder choices" }),
    projectRates: z
      .array(
        z.object({
          project: z.string().openapi({ description: "The project of one of the preview's projectRates" }),
          hourlyRate: Money.nullable().openapi({ description: "In the currency the preview gives; null takes an entered rate away" }),
        }),
      )
      .optional(),
  })
  .openapi("ImportChange");

const CsvFile = z
  .object({ file: z.string().openapi({ description: "The CSV export as text, with a header row, separated by commas, semicolons or tabs" }) })
  .openapi("CsvFile");

const CsvMapping = z
  .object(Object.fromEntries(csvFields.map((field) => [field, z.string().optional()])) as Record<(typeof csvFields)[number], z.ZodOptional<z.ZodString>>)
  .openapi("CsvMapping", {
    description:
      "The column of the file for each field. date, project and duration, or start and end, are needed. Durations such as 1.5, 1,5, 1:30 and 01:30:00 are read. Without client, time goes to a client named No client. Without person every row is the user's. Without billable every row is billable. invoiced holds yes or no, or the invoice number. rate is per hour; with an amount instead, the rate is derived from the duration. Without currency, amounts are in the workspace's default currency. Without id, a row is recognised again by its date, project, task, duration, note and start",
    example: { date: "Date", client: "Client", project: "Project", task: "Task", duration: "Duration", note: "Description" },
  });

const CsvColumns = z
  .object({
    columns: z.array(z.string()).openapi({ example: ["Date", "Project", "Duration"] }),
    recognised: z
      .object({
        tool: z.string().openapi({ example: "Harvest" }),
        mapping: CsvMapping,
      })
      .nullable()
      .openapi({
        description:
          "Set when the headers are those of a time export of Harvest, Toggl, Clockify or Kimai: the tool and the mapping to start from, which the user can change. null for any other file, which has no mapping filled in",
      }),
  })
  .openapi("CsvColumns");

const CsvUpload = CsvFile.extend({
  tool: z.string().openapi({ description: "The tool the file was exported from, shown with the time it brings", example: "Toggl" }),
  mapping: CsvMapping,
}).openapi("CsvUpload");

const ImportResult = z.object({ id: z.uuid(), source: ImportSource, counts: ImportCounts }).openapi("ImportResult");

const PastImport = z
  .object({
    id: z.uuid(),
    source: ImportSource,
    tool: z.string().openapi({ description: "The tool the time came from", example: "Harvest" }),
    confirmedAt: z.iso.datetime().openapi({ description: "When the import was written" }),
    counts: ImportCounts,
  })
  .openapi("PastImport");

const PastImports = z.object({ imports: z.array(PastImport) }).openapi("PastImports");

const RemovedCounts = z
  .object({ clients: z.int(), projects: z.int(), tasks: z.int(), timeEntries: z.int() })
  .openapi("RemovedCounts", { description: "How many records of each kind an undo removed" });

const UndoneImport = z
  .object({
    id: z.uuid(),
    source: ImportSource,
    tool: z.string().openapi({ description: "The tool the time came from", example: "Harvest" }),
    removed: RemovedCounts,
  })
  .openapi("UndoneImport");

const HarvestCredentials = z
  .object({
    token: z.string().openapi({ description: "A Harvest personal access token; used only while fetching and never stored" }),
    accountId: z.string().openapi({ description: "The Harvest account id that belongs to the token", example: "123456" }),
  })
  .openapi("HarvestCredentials");

const ImportConfirmation = z
  .object({
    invoiceNumbering: InvoiceNumberingInput.nullable()
      .optional()
      .openapi({
        description:
          "The invoice numbering to set with the import, such as the suggestion of the preview, changed or not. Left out or null, the numbering is left alone. Refused whenever the preview suggests none: once the workspace has a finalised invoice or has changed its numbering, for a member, who may not change the numbering, or when the source has no invoice numbers",
      }),
  })
  .openapi("ImportConfirmation");

const importId = z.object({ id: z.string().openapi({ format: "uuid" }) });

const importNotFound = {
  404: { description: "The user has no such staged import: it expired, was confirmed already or never existed", content: json(Problem) },
} as const;

const stageHarvest = createRoute({
  method: "post",
  path: "/v1/imports/harvest",
  summary: "Fetch the user's Harvest account once and stage it as an import for 24 hours",
  description:
    "Fetches the Harvest account and writes nothing yet. A token without admin rights brings its own projects and time; an admin token brings the whole account and everyone's time, with its own user chosen until the user picks another. A running timer is skipped. When Harvest answers 429, fetching waits for its Retry-After and continues.",
  request: { body: { content: json(HarvestCredentials), required: true } },
  responses: {
    201: { description: "The staged import", content: json(ImportPreview) },
    409: { description: "The workspace has no country yet, which imported clients get", content: json(Problem) },
    502: { description: "Harvest could not be reached or failed", content: json(Problem) },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const csvColumns = createRoute({
  method: "post",
  path: "/v1/imports/csv/columns",
  summary: "Read the columns of a CSV export, to map them to Huygen's fields",
  request: { body: { content: json(CsvFile), required: true } },
  responses: {
    200: { description: "The columns of the header row", content: json(CsvColumns) },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const stageCsv = createRoute({
  method: "post",
  path: "/v1/imports/csv",
  summary: "Read a CSV export with its column mapping and stage it as an import for 24 hours",
  description:
    "Reads every row once and writes nothing yet. A row that cannot be read is refused on the field of its column. When the dates fit more than one order, or the file holds more than one person, the preview asks the user to choose before it brings in time.",
  request: { body: { content: json(CsvUpload), required: true } },
  responses: {
    201: { description: "The staged import", content: json(ImportPreview) },
    409: { description: "The workspace has no country yet, which imported clients get", content: json(Problem) },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const preview = createRoute({
  method: "get",
  path: "/v1/imports/{id}",
  summary: "Preview a staged import",
  request: { params: importId },
  responses: {
    200: { description: "The staged import", content: json(ImportPreview) },
    ...importNotFound,
    ...unauthenticated,
    ...forbidden,
  },
});

const change = createRoute({
  method: "patch",
  path: "/v1/imports/{id}",
  summary: "Make the choices a staged import asks for",
  description:
    "Picks whose time comes over from the preview's people, as with an admin Harvest token or a file with a person column; the order of the dates of a file; and the hourly rates of the projects of a file without rates.",
  request: { params: importId, body: { content: json(ImportChange), required: true } },
  responses: {
    200: { description: "The staged import", content: json(ImportPreview) },
    ...importNotFound,
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const confirm = createRoute({
  method: "post",
  path: "/v1/imports/{id}/confirm",
  summary: "Write a staged import",
  description:
    "Writes what the preview shows, from the staged data: new clients, projects and tasks, and the new time entries with the rate each had in the source. Matched records are never changed. Records an earlier import created are skipped. Time invoiced in the source comes over invoiced there and locked.",
  request: { params: importId, body: { content: json(ImportConfirmation) } },
  responses: {
    200: { description: "The import was written", content: json(ImportResult) },
    ...importNotFound,
    ...freePlanLimit,
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const list = createRoute({
  method: "get",
  path: "/v1/imports",
  summary: "List the user's past imports",
  description: "The imports the user confirmed and did not undo, newest first, with their source, when they were written and their counts.",
  responses: {
    200: { description: "The past imports", content: json(PastImports) },
    ...unauthenticated,
    ...forbidden,
  },
});

const undo = createRoute({
  method: "post",
  path: "/v1/imports/{id}/undo",
  summary: "Undo an import as a whole",
  description:
    "Removes the time entries, tasks, projects and clients the import created, and nothing that existed before: a matched client, project or task stays, without the imported time. A client, project or task the import created that has since been used outside it, such as a project with time the user added, stays too, and so do the tasks of a project that stays. Refused while any of the import's time is on an invoice, draft or final. Afterwards the same import can run again.",
  request: { params: importId },
  responses: {
    200: { description: "The import was undone", content: json(UndoneImport) },
    404: { description: "The user has no such confirmed import: it was undone already or never existed", content: json(Problem) },
    409: { description: "Time from the import is on an invoice", content: json(Problem) },
    ...unauthenticated,
    ...forbidden,
  },
});

function representation(staged: PreviewOfImport) {
  return { ...staged, stagedAt: staged.stagedAt.toISOString(), expiresAt: staged.expiresAt.toISOString() };
}

export function importRoutes(database: Database, fetchHarvest: FetchHarvest, billing: boolean) {
  return createRouter()
    .openapi(list, async (c) => {
      const past = await listImports(database, c.get("actor"));
      return c.json({ imports: past.map(({ confirmedAt, ...rest }) => ({ ...rest, confirmedAt: confirmedAt.toISOString() })) }, 200);
    })
    .openapi(stageHarvest, async (c) => {
      return c.json(representation(await stageHarvestImport(database, c.get("actor"), c.req.valid("json"), fetchHarvest)), 201);
    })
    .openapi(csvColumns, async (c) => {
      return c.json(readImportColumns(c.get("actor"), c.req.valid("json").file), 200);
    })
    .openapi(stageCsv, async (c) => {
      return c.json(representation(await stageCsvImport(database, c.get("actor"), c.req.valid("json"))), 201);
    })
    .openapi(preview, async (c) => {
      return c.json(representation(await getImportPreview(database, c.get("actor"), c.req.valid("param").id)), 200);
    })
    .openapi(change, async (c) => {
      const { id } = c.req.valid("param");
      return c.json(representation(await changeImport(database, c.get("actor"), id, c.req.valid("json"))), 200);
    })
    .openapi(confirm, async (c) => {
      return c.json(await confirmImport(database, c.get("actor"), c.req.valid("param").id, c.req.valid("json"), { billing }), 200);
    })
    .openapi(undo, async (c) => {
      return c.json(await undoImport(database, c.get("actor"), c.req.valid("param").id), 200);
    });
}
