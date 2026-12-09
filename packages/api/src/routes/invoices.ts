import { createRoute, z } from "@hono/zod-openapi";
import {
  changeDraftInvoiceLine,
  createDraftInvoice,
  deleteDraftInvoice,
  deleteDraftInvoiceLine,
  getInvoice,
  getInvoiceDocument,
  listInvoices,
  reorderDraftInvoiceLines,
  vatRateFromBasisPoints,
  type Database,
  type Invoice as DomainInvoice,
} from "@huygen/domain";
import { renderInvoicePdf } from "../pdf/invoice-pdf";
import { createRouter } from "../router";
import { Money, Problem, invalidInput, json, unauthenticated } from "../schemas";

const date = z.string().openapi({ description: "A calendar date as YYYY-MM-DD", example: "2026-11-01" });

const vatRate = z.string().openapi({ description: "A percentage with at most two decimals", example: "21" });

const NewDraftInvoice = z
  .object({
    clientId: z.string().openapi({ format: "uuid" }),
    from: date.openapi({ description: "The first day of the period, inclusive", example: "2026-11-01" }),
    to: date.openapi({ description: "The last day of the period, inclusive", example: "2026-11-30" }),
  })
  .openapi("NewDraftInvoice");

const status = z.enum(["draft"]).openapi({ description: "A draft is not final and has no invoice number" });

const number = z.null().openapi({ description: "The invoice number; a draft has none" });

const client = z.object({ id: z.uuid(), name: z.string().openapi({ example: "Acme" }) });

const period = z.object({ from: date, to: date.openapi({ example: "2026-11-30" }) });

const InvoicedTimeEntry = z
  .object({
    id: z.uuid(),
    date,
    durationMinutes: z.number().openapi({ example: 90 }),
    note: z.string().nullable().openapi({ example: "Kick-off meeting" }),
  })
  .openapi("InvoicedTimeEntry");

const InvoiceLine = z
  .object({
    id: z.uuid(),
    description: z.string().openapi({ example: "Website, Design" }),
    project: z.object({ id: z.uuid(), name: z.string().openapi({ example: "Website" }) }),
    task: z
      .object({ id: z.uuid(), name: z.string().openapi({ example: "Design" }) })
      .nullable()
      .openapi({ description: "The task of the line's entries; null for entries without a task" }),
    minutes: z
      .number()
      .openapi({ description: "The minutes billed; the total of the line's entries until the line is changed", example: 150 }),
    rate: Money.openapi({ description: "The hourly rate billed; the rate the entries were recorded at until the line is changed" }),
    amount: Money.openapi({ description: "Minutes × rate ÷ 60, rounded half up to the cent" }),
    vatRate,
    original: z
      .object({ minutes: z.number().openapi({ example: 345 }), rate: Money })
      .nullable()
      .openapi({ description: "The minutes and rate of the line before it was first changed; null for a line that was never changed" }),
    entries: z.array(InvoicedTimeEntry).openapi({ description: "The time entries on the line, as recorded" }),
  })
  .openapi("InvoiceLine");

const Totals = z
  .object({
    subtotal: Money,
    vat: z.array(
      z.object({
        rate: vatRate,
        base: Money.openapi({ description: "The sum of the lines with this VAT rate" }),
        amount: Money.openapi({ description: "The VAT over the base, rounded half up to the cent" }),
      }),
    ),
    total: Money,
  })
  .openapi("Totals");

const Invoice = z
  .object({ id: z.uuid(), status, number, client, period, lines: z.array(InvoiceLine), totals: Totals })
  .openapi("Invoice");

const InvoiceSummary = z
  .object({ id: z.uuid(), status, number, client, period, total: Money })
  .openapi("InvoiceSummary");

const InvoiceLineChange = z
  .object({
    description: z.string().optional().openapi({ example: "Website redesign" }),
    duration: z
      .string()
      .optional()
      .openapi({ description: "The hours billed, as h:mm or decimal hours, at most 10000", example: "5:20" }),
    rate: Money.optional().openapi({ description: "The hourly rate billed" }),
    vatRate: vatRate.optional(),
  })
  .openapi("InvoiceLineChange", { description: "The fields to change; a field left out keeps its value" });

const LineOrder = z
  .object({
    lineIds: z.array(z.string().openapi({ format: "uuid" })).openapi({ description: "Every line of the draft once, in the new order" }),
  })
  .openapi("LineOrder");

const invoiceId = z.string().openapi({ format: "uuid" });

const draftRefusals = {
  404: { description: "The workspace has no such invoice, or the invoice has no such line", content: json(Problem) },
  409: { description: "The invoice is not a draft", content: json(Problem) },
} as const;

function representationOf(invoice: DomainInvoice) {
  return {
    ...invoice,
    lines: invoice.lines.map((line) => ({ ...line, vatRate: vatRateFromBasisPoints(line.vatRate) })),
    totals: {
      ...invoice.totals,
      vat: invoice.totals.vat.map((vat) => ({ ...vat, rate: vatRateFromBasisPoints(vat.rate) })),
    },
  };
}

const list = createRoute({
  method: "get",
  path: "/v1/invoices",
  summary: "List the invoices of the workspace, newest first, with client, period and total",
  responses: {
    200: { description: "The invoices", content: json(z.object({ invoices: z.array(InvoiceSummary) })) },
    ...unauthenticated,
  },
});

const create = createRoute({
  method: "post",
  path: "/v1/invoices",
  summary:
    "Create a draft invoice for a client from every time entry of its projects in the period that is not on an invoice yet; it is not sent",
  request: { body: { content: json(NewDraftInvoice), required: true } },
  responses: {
    201: { description: "The draft invoice; its time entries can no longer be changed", content: json(Invoice) },
    409: { description: "The client has no uninvoiced time in the period; no draft was created", content: json(Problem) },
    ...invalidInput,
    ...unauthenticated,
  },
});

const show = createRoute({
  method: "get",
  path: "/v1/invoices/{id}",
  summary: "Show an invoice with its lines, the time entries of each line, and the totals",
  request: { params: z.object({ id: z.string().openapi({ format: "uuid" }) }) },
  responses: {
    200: { description: "The invoice", content: json(Invoice) },
    404: { description: "The workspace has no such invoice", content: json(Problem) },
    ...unauthenticated,
  },
});

const pdf = createRoute({
  method: "get",
  path: "/v1/invoices/{id}/pdf",
  summary:
    "Download an invoice as a PDF in English: seller, client, date, period, lines, VAT and total, marked as a draft, ending with the time specification of each line",
  request: { params: z.object({ id: z.string().openapi({ format: "uuid" }) }) },
  responses: {
    200: {
      description: "The invoice as a PDF, sent as an attachment",
      content: { "application/pdf": { schema: z.string().openapi({ format: "binary" }) } },
    },
    404: { description: "The workspace has no such invoice", content: json(Problem) },
    ...unauthenticated,
  },
});

const remove = createRoute({
  method: "delete",
  path: "/v1/invoices/{id}",
  summary:
    "Delete a draft invoice with its lines; its time entries are no longer on an invoice and can be changed, deleted and put on a new draft",
  request: { params: z.object({ id: z.string().openapi({ format: "uuid" }) }) },
  responses: {
    204: { description: "The draft was deleted" },
    404: { description: "The workspace has no such invoice", content: json(Problem) },
    ...unauthenticated,
  },
});

const changeLine = createRoute({
  method: "patch",
  path: "/v1/invoices/{id}/lines/{lineId}",
  summary:
    "Change the description, hours, rate or VAT rate of a line of a draft; the amount and totals follow. A changed line keeps its time entries and records the hours and rate it had before its first change",
  request: {
    params: z.object({ id: invoiceId, lineId: z.string().openapi({ format: "uuid" }) }),
    body: { content: json(InvoiceLineChange), required: true },
  },
  responses: {
    200: { description: "The draft with the changed line", content: json(Invoice) },
    ...draftRefusals,
    ...invalidInput,
    ...unauthenticated,
  },
});

const deleteLine = createRoute({
  method: "delete",
  path: "/v1/invoices/{id}/lines/{lineId}",
  summary:
    "Delete a line of a draft; its time entries are no longer on an invoice and can be changed, deleted and put on a new draft. The last line cannot be deleted; delete the draft instead",
  request: { params: z.object({ id: invoiceId, lineId: z.string().openapi({ format: "uuid" }) }) },
  responses: {
    200: { description: "The draft without the line", content: json(Invoice) },
    404: draftRefusals[404],
    409: { description: "The invoice is not a draft, or the line is its last", content: json(Problem) },
    ...unauthenticated,
  },
});

const orderLines = createRoute({
  method: "put",
  path: "/v1/invoices/{id}/line-order",
  summary: "Put the lines of a draft in a new order, which the app and the PDF keep",
  request: { params: z.object({ id: invoiceId }), body: { content: json(LineOrder), required: true } },
  responses: {
    200: { description: "The draft with its lines in the new order", content: json(Invoice) },
    ...draftRefusals,
    ...invalidInput,
    ...unauthenticated,
  },
});

export function invoiceRoutes(database: Database) {
  return createRouter()
    .openapi(list, async (c) => {
      return c.json({ invoices: await listInvoices(database, c.get("actor")) }, 200);
    })
    .openapi(create, async (c) => {
      return c.json(representationOf(await createDraftInvoice(database, c.get("actor"), c.req.valid("json"))), 201);
    })
    .openapi(show, async (c) => {
      return c.json(representationOf(await getInvoice(database, c.get("actor"), c.req.valid("param").id)), 200);
    })
    .openapi(pdf, async (c) => {
      const document = await getInvoiceDocument(database, c.get("actor"), c.req.valid("param").id);
      const { from, to } = document.invoice.period;
      return c.body(await renderInvoicePdf(document, new Date()), 200, {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="draft-invoice-${from}-${to}.pdf"`,
      });
    })
    .openapi(remove, async (c) => {
      await deleteDraftInvoice(database, c.get("actor"), c.req.valid("param").id);
      return c.body(null, 204);
    })
    .openapi(changeLine, async (c) => {
      const { id, lineId } = c.req.valid("param");
      const invoice = await changeDraftInvoiceLine(database, c.get("actor"), id, lineId, c.req.valid("json"));
      return c.json(representationOf(invoice), 200);
    })
    .openapi(deleteLine, async (c) => {
      const { id, lineId } = c.req.valid("param");
      return c.json(representationOf(await deleteDraftInvoiceLine(database, c.get("actor"), id, lineId)), 200);
    })
    .openapi(orderLines, async (c) => {
      const { lineIds } = c.req.valid("json");
      const invoice = await reorderDraftInvoiceLines(database, c.get("actor"), c.req.valid("param").id, lineIds);
      return c.json(representationOf(invoice), 200);
    });
}
