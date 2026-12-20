import { createRoute, z } from "@hono/zod-openapi";
import {
  changeInvoiceNumbering,
  changeInvoiceRounding,
  deleteWorkspace,
  getInvoiceNumbering,
  getInvoiceRounding,
  getWorkspace,
  getWorkspaceSettings,
  invoiceRoundingDirections,
  invoiceRoundingSteps,
  updateWorkspaceSettings,
  type BillingPort,
  type Database,
} from "@huygen/domain";
import { createRouter } from "../router";
import {
  Currency,
  Language,
  fixedPeppolIdentifierInput,
  forbidden,
  invalidInput,
  json,
  paymentTermDays,
  peppolIdentifierFields,
  todayQuery,
  unauthenticated,
} from "../schemas";

const Workspace = z
  .object({
    id: z.uuid(),
    createdAt: z.iso.datetime().openapi({ example: "2026-12-03T21:30:00.000Z" }),
  })
  .openapi("Workspace");

const optionalDetail = z.string().max(200, "Keep this under 200 characters.").nullish();

const WorkspaceSettingsInput = z
  .object({
    companyName: z
      .string({ error: "Enter the company name." })
      .max(200, "Keep the company name under 200 characters.")
      .openapi({ description: "Must not be blank", example: "Acme Consulting B.V." }),
    street: optionalDetail.openapi({ example: "Keizersgracht 1" }),
    postalCode: optionalDetail.openapi({ example: "1015 CJ" }),
    city: optionalDetail.openapi({ example: "Amsterdam" }),
    country: z
      .string({ error: "Choose a country by its two-letter ISO code, such as NL." })
      .nullish()
      .openapi({ description: "ISO 3166-1 alpha-2 code, in any case; empty or null for a workspace without a country", example: "NL" }),
    vatNumber: optionalDetail.openapi({ example: "NL123456789B01" }),
    defaultVatRate: z
      .string({ error: "Enter the tax rate as a percentage, such as 21 or 9.5." })
      .openapi({
        description: "A percentage from 0 to 100 as a decimal string, with at most two decimals",
        example: "21",
      }),
    taxName: z
      .string({ error: "Enter the name of the tax, such as VAT." })
      .trim()
      .min(1, "Enter the name of the tax, such as VAT.")
      .max(30, "Keep the tax name to 30 characters or fewer.")
      .openapi({
        description: "The name of the tax on invoices of a workspace outside the EU or without a country, such as VAT, GST or Sales tax; at most 30 characters, must not be blank",
        example: "VAT",
      }),
    legalName: optionalDetail.openapi({ description: "The registered name of the business", example: "Acme Consulting B.V." }),
    companyRegistrationNumber: optionalDetail.openapi({
      description: "The number the business is registered under, such as a Chamber of Commerce number",
      example: "12345678",
    }),
    iban: optionalDetail.openapi({
      description: "Checked for a valid format and checksum; spaces and case are ignored",
      example: "NL91ABNA0417164300",
    }),
    bic: optionalDetail.openapi({ example: "ABNANL2A" }),
    paymentTermDays: paymentTermDays.openapi({ description: "Whole days from 0 to 365", example: 30 }),
    fixedPeppolIdentifier: fixedPeppolIdentifierInput,
    contactName: optionalDetail.openapi({ description: "The seller contact on e-invoices; XRechnung needs it", example: "Ada Jansen" }),
    contactPhone: optionalDetail.openapi({ description: "The seller contact's phone number; XRechnung needs it", example: "+31 20 123 4567" }),
    contactEmail: optionalDetail.openapi({
      description: "The seller contact's email address; XRechnung needs it",
      example: "billing@acme.example",
    }),
    defaultLanguage: Language.optional().openapi({
      description:
        "The language of a new client, unless the workspace's country requires one, as France requires French. Left out, the workspace keeps its default language",
    }),
    defaultCurrency: Currency.optional().openapi({
      description: "The currency of a new client. Left out, the workspace keeps its default currency",
    }),
    invoiceEmailAddress: z
      .string({ error: "Enter an email address, such as billing@example.com." })
      .max(320, "Keep the invoice email address under 320 characters.")
      .optional()
      .openapi({
        description: "Where replies to emailed invoices go. Left out, the workspace keeps its invoice email address",
        example: "invoices@acme.example",
      }),
  })
  .openapi("WorkspaceSettingsInput");

const WorkspaceSettings = z
  .object({
    companyName: z.string().nullable().openapi({ example: "Acme Consulting B.V." }),
    street: z.string().nullable().openapi({ example: "Keizersgracht 1" }),
    postalCode: z.string().nullable().openapi({ example: "1015 CJ" }),
    city: z.string().nullable().openapi({ example: "Amsterdam" }),
    country: z.string().nullable().openapi({ description: "ISO 3166-1 alpha-2 code", example: "NL" }),
    vatNumber: z.string().nullable().openapi({ example: "NL123456789B01" }),
    defaultVatRate: z.string().openapi({ description: "A percentage as a decimal string", example: "21" }),
    taxName: z.string().openapi({ description: "The name of the tax on invoices of a workspace outside the EU or without a country; in the EU invoices use the word of the invoice language. VAT for a new workspace", example: "VAT" }),
    legalName: z.string().nullable().openapi({ example: "Acme Consulting B.V." }),
    companyRegistrationNumber: z.string().nullable().openapi({
      description: "The number the business is registered under, such as a Chamber of Commerce number",
      example: "12345678",
    }),
    iban: z.string().nullable().openapi({ description: "Without spaces, in capitals", example: "NL91ABNA0417164300" }),
    bic: z.string().nullable().openapi({ example: "ABNANL2A" }),
    paymentTermDays: z.int().openapi({ description: "The default payment term in days; 30 for a new workspace", example: 30 }),
    ...peppolIdentifierFields,
    contactName: z.string().nullable().openapi({ description: "The seller contact on e-invoices", example: "Ada Jansen" }),
    contactPhone: z.string().nullable().openapi({ example: "+31 20 123 4567" }),
    contactEmail: z.string().nullable().openapi({ example: "billing@acme.example" }),
    defaultLanguage: Language.openapi({
      description:
        "The language of a new client, unless the workspace's country requires one, as France requires French; English for a new workspace",
    }),
    defaultCurrency: Currency.openapi({ description: "The currency of a new client; EUR for a new workspace" }),
    invoiceEmailAddress: z.string().nullable().openapi({
      description: "Where replies to emailed invoices go; the owner's login address for a new workspace",
      example: "invoices@acme.example",
    }),
  })
  .openapi("WorkspaceSettings");

const stepMinutesDescription = "The step in minutes to round each time entry to on a new draft invoice: 6, 15 or 30; null rounds nothing";
const directionDescription = "Whether to round up to the next step or to the nearest step, where half a step rounds up";

const InvoiceRoundingInput = z
  .object({
    stepMinutes: z
      .number({ error: "Choose no rounding or a step of 6, 15 or 30 minutes." })
      .nullable()
      .openapi({ description: stepMinutesDescription, enum: [...invoiceRoundingSteps, null], example: 15 }),
    direction: z
      .string({ error: "Choose to round up or to the nearest step." })
      .openapi({ description: directionDescription, enum: [...invoiceRoundingDirections], example: "up" }),
  })
  .openapi("InvoiceRoundingInput");

const InvoiceRounding = z
  .object({
    stepMinutes: z
      .number()
      .nullable()
      .openapi({ description: stepMinutesDescription, enum: [...invoiceRoundingSteps, null], example: 15 }),
    direction: z.enum(invoiceRoundingDirections).openapi({ description: directionDescription, example: "up" }),
  })
  .openapi("InvoiceRounding");

const prefixDescription =
  "A prefix of up to 20 letters, digits and the signs - / . _ with at least one letter, not ending in a digit, for one continuous series such as INV-0001; null numbers in a series per year, such as 2026-0001";
const prefixProblem = {
  error: "Enter a prefix of up to 20 letters, digits and the signs - / . _ with at least one letter, not ending in a digit.",
};
const nextNumberProblem = { error: "Enter a whole number from 1 to 999999999." };

export const InvoiceNumberingInput = z
  .object({
    prefix: z.string(prefixProblem).nullable().openapi({ description: prefixDescription, example: "INV-" }),
    nextNumber: z
      .number(nextNumberProblem)
      .optional()
      .openapi({
        description:
          "The number the next finalised invoice of the series gets, from 1 to 999999999; it must be above every number already used in the series. Left out, the series keeps counting where it is",
        example: 120,
      }),
  })
  .openapi("InvoiceNumberingInput");

const InvoiceNumbering = z
  .object({
    prefix: z.string().nullable().openapi({ description: prefixDescription, example: "INV-" }),
    nextNumber: z.int().openapi({ description: "The number the next finalised invoice of the series gets", example: 120 }),
    nextInvoiceNumber: z.string().openapi({
      description: "The invoice number the next finalised invoice gets, for an invoice date of today",
      example: "INV-0120",
    }),
  })
  .openapi("InvoiceNumbering");

const numberingToday = todayQuery("whose year picks the series when numbering per year");

const showWorkspace = createRoute({
  method: "get",
  path: "/v1/workspace",
  summary: "Show the workspace of the current session",
  responses: { 200: { description: "The workspace", content: json(Workspace) }, ...unauthenticated },
});

const WorkspaceDeletion = z
  .object({
    name: z
      .string({ error: "Type the name of the workspace to delete it." })
      .openapi({ description: "The workspace's company name, or Unnamed workspace for a workspace without one", example: "Acme Consulting B.V." }),
  })
  .openapi("WorkspaceDeletion");

const removeWorkspace = createRoute({
  method: "delete",
  path: "/v1/workspace",
  summary: "Delete the workspace with all its data",
  description:
    "Only the owner deletes the workspace, after typing its name. Its clients, projects, tasks, rates, time, invoices and credit notes with their PDFs, sends and payments, its Peppol connection, imports, invitations, memberships and connected apps are deleted in one go, and this cannot be undone. Invoices may have to be kept for years by law: download them first. The members keep their accounts and lose access. Its subscription to the paid plan is cancelled at once, without a refund.",
  request: { body: { content: json(WorkspaceDeletion), required: true } },
  responses: { 204: { description: "The workspace was deleted" }, ...invalidInput, ...unauthenticated, ...forbidden },
});

const showSettings = createRoute({
  method: "get",
  path: "/v1/workspace/settings",
  summary: "Show the company details, default tax rate, tax name and invoice details of the workspace",
  responses: { 200: { description: "The workspace settings", content: json(WorkspaceSettings) }, ...unauthenticated, ...forbidden },
});

const saveSettings = createRoute({
  method: "put",
  path: "/v1/workspace/settings",
  summary: "Save the company details, default tax rate, tax name and invoice details of the workspace",
  description: "Requires the owner or admin role.",
  request: { body: { content: json(WorkspaceSettingsInput), required: true } },
  responses: {
    200: { description: "The saved workspace settings", content: json(WorkspaceSettings) },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const showInvoiceRounding = createRoute({
  method: "get",
  path: "/v1/workspace/invoice-rounding",
  summary: "Show how the workspace rounds the time entries on a new draft invoice",
  responses: { 200: { description: "The invoice rounding", content: json(InvoiceRounding) }, ...unauthenticated, ...forbidden },
});

const saveInvoiceRounding = createRoute({
  method: "put",
  path: "/v1/workspace/invoice-rounding",
  summary: "Change how the workspace rounds the time entries on a new draft invoice",
  description:
    "Requires the owner or admin role. Each entry is rounded when it is put on a draft; drafts that exist keep their minutes, and the entries keep their real duration.",
  request: { body: { content: json(InvoiceRoundingInput), required: true } },
  responses: {
    200: { description: "The saved invoice rounding", content: json(InvoiceRounding) },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const showInvoiceNumbering = createRoute({
  method: "get",
  path: "/v1/workspace/invoice-numbering",
  summary: "Show how the workspace numbers its invoices and the number the next finalised invoice gets",
  request: { query: numberingToday },
  responses: {
    200: { description: "The invoice numbering", content: json(InvoiceNumbering) },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const saveInvoiceNumbering = createRoute({
  method: "put",
  path: "/v1/workspace/invoice-numbering",
  summary: "Change how the workspace numbers its invoices",
  description:
    "Requires the owner or admin role. Choose a series per year or one continuous series with a prefix, and optionally the next number of the series that applies today. Numbers already used stay used: the next number must be above them.",
  request: { query: numberingToday, body: { content: json(InvoiceNumberingInput), required: true } },
  responses: {
    200: { description: "The saved invoice numbering", content: json(InvoiceNumbering) },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

export function workspaceRoutes(database: Database, billing: BillingPort | null) {
  return createRouter()
    .openapi(showWorkspace, async (c) => {
      const workspace = await getWorkspace(database, c.get("actor"));
      return c.json({ id: workspace.id, createdAt: workspace.createdAt.toISOString() }, 200);
    })
    .openapi(removeWorkspace, async (c) => {
      await deleteWorkspace(database, c.get("actor"), c.req.valid("json"), billing);
      return c.body(null, 204);
    })
    .openapi(showSettings, async (c) => c.json(await getWorkspaceSettings(database, c.get("actor")), 200))
    .openapi(saveSettings, async (c) =>
      c.json(await updateWorkspaceSettings(database, c.get("actor"), c.req.valid("json")), 200),
    )
    .openapi(showInvoiceRounding, async (c) => c.json(await getInvoiceRounding(database, c.get("actor")), 200))
    .openapi(saveInvoiceRounding, async (c) =>
      c.json(await changeInvoiceRounding(database, c.get("actor"), c.req.valid("json")), 200),
    )
    .openapi(showInvoiceNumbering, async (c) =>
      c.json(await getInvoiceNumbering(database, c.get("actor"), c.req.valid("query").today), 200),
    )
    .openapi(saveInvoiceNumbering, async (c) =>
      c.json(await changeInvoiceNumbering(database, c.get("actor"), c.req.valid("json"), c.req.valid("query").today), 200),
    );
}
