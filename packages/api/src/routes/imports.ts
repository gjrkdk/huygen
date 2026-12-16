import { createRoute, z } from "@hono/zod-openapi";
import {
  choosePerson,
  confirmImport,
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
import { invalidInput, json, Problem, unauthenticated } from "../schemas";
import { InvoiceNumberingInput } from "./workspace";

const ImportSource = z.enum(importSources).openapi("ImportSource", { description: "Where an import comes from", example: "harvest" });

const outcome = z.enum(importOutcomes).openapi("ImportOutcome", {
  description:
    "new: the import creates it; matched: a record with the same name, ignoring case and surrounding spaces, already exists and is used without being changed; imported_before: an earlier import created it, so it is skipped",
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
          "A suggestion to continue Huygen's invoice numbering after the source, only for a workspace without finalised invoices and a source with invoice numbers; otherwise null",
      }),
  })
  .openapi("ImportPreview", {
    description:
      "What confirming a staged import writes, worked out again from the staged data each time it is shown. A project matches within its client.",
  });

const ImportChange = z
  .object({ person: z.string().openapi({ description: "The sourceId of one of the preview's people", example: "7" }) })
  .openapi("ImportChange");

const ImportResult = z.object({ id: z.uuid(), source: ImportSource, counts: ImportCounts }).openapi("ImportResult");

const PastImport = z
  .object({
    id: z.uuid(),
    source: ImportSource,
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
          "The invoice numbering to set with the import, such as the suggestion of the preview, changed or not. Left out or null, the numbering is left alone. Refused whenever the preview suggests none: once the workspace has a finalised invoice, for a member, who may not change the numbering, or when the source has no invoice numbers",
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
  },
});

const change = createRoute({
  method: "patch",
  path: "/v1/imports/{id}",
  summary: "Choose whose time a staged import brings in",
  description: "With an admin token the source holds everyone's time; the user picks themself from the preview's people.",
  request: { params: importId, body: { content: json(ImportChange), required: true } },
  responses: {
    200: { description: "The staged import", content: json(ImportPreview) },
    ...importNotFound,
    ...invalidInput,
    ...unauthenticated,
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
    ...invalidInput,
    ...unauthenticated,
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
  },
});

function representation(staged: PreviewOfImport) {
  return { ...staged, stagedAt: staged.stagedAt.toISOString(), expiresAt: staged.expiresAt.toISOString() };
}

export function importRoutes(database: Database, fetchHarvest: FetchHarvest) {
  return createRouter()
    .openapi(list, async (c) => {
      const past = await listImports(database, c.get("actor"));
      return c.json({ imports: past.map(({ confirmedAt, ...rest }) => ({ ...rest, confirmedAt: confirmedAt.toISOString() })) }, 200);
    })
    .openapi(stageHarvest, async (c) => {
      return c.json(representation(await stageHarvestImport(database, c.get("actor"), c.req.valid("json"), fetchHarvest)), 201);
    })
    .openapi(preview, async (c) => {
      return c.json(representation(await getImportPreview(database, c.get("actor"), c.req.valid("param").id)), 200);
    })
    .openapi(change, async (c) => {
      const { id } = c.req.valid("param");
      return c.json(representation(await choosePerson(database, c.get("actor"), id, c.req.valid("json").person)), 200);
    })
    .openapi(confirm, async (c) => {
      return c.json(await confirmImport(database, c.get("actor"), c.req.valid("param").id, c.req.valid("json")), 200);
    })
    .openapi(undo, async (c) => {
      return c.json(await undoImport(database, c.get("actor"), c.req.valid("param").id), 200);
    });
}
