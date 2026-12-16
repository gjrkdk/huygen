import { createRoute, z } from "@hono/zod-openapi";
import {
  addDraftInvoiceLine,
  changeDraftInvoice,
  changeDraftInvoiceLine,
  createDraftInvoice,
  creditInvoice,
  deleteDraftInvoice,
  deleteDraftInvoiceLine,
  emailInvoice,
  fileNameOf,
  finaliseInvoice,
  getInvoice,
  getInvoiceEmail,
  getInvoicePdf,
  getInvoiceXml,
  listInvoices,
  clearInvoicePayment,
  invoiceProgresses,
  markInvoiceAsPaid,
  markInvoiceAsSent,
  progressFilters,
  quantityFromThousandths,
  reorderDraftInvoiceLines,
  takeTimeEntryOffDraft,
  eInvoiceFormats,
  exchangeRateSources,
  ratesPerEuroOf,
  taxCategories,
  unitRateOf,
  vatRateFromBasisPoints,
  type Actor,
  type Database,
  type EmailTransport,
  type FetchReferenceRates,
  type NationalVat as DomainNationalVat,
  type InvoiceLine as DomainInvoiceLine,
  type InvoiceSend as DomainInvoiceSend,
  type InvoiceFilter,
  type InvoiceWithDates,
} from "@huygen/domain";
import { renderInvoicePdf } from "../pdf/invoice-pdf";
import { createRouter } from "../router";
import { Currency, Language, Money, PeppolSendStatus, Problem, TaxTreatment, invalidInput, json, todayQuery, unauthenticated, forbidden } from "../schemas";

const date = z.string().openapi({ description: "A calendar date as YYYY-MM-DD", example: "2026-11-01" });

const today = todayQuery("which is the invoice date of a draft without a chosen one");

const progressDay = todayQuery("on which the progress is derived, so an invoice is overdue from the day after its due date");

const timeSpecificationProblem = { error: "Choose whether the PDF includes the time specification." };

const peopleProblem = { error: "Choose whether the time specification shows who did the work." };

const includesPeopleDescription =
  "Whether each entry in the time specification of the PDF shows the person who did the work; off by default, and fixed by finalising";

const DraftInvoiceChange = z
  .object({
    invoiceDate: date.nullish().openapi({
      description: "A calendar date as YYYY-MM-DD; null clears it, so the draft gets the day it is finalised",
      example: "2026-12-01",
    }),
    dueDate: date.nullish().openapi({
      description: "A calendar date as YYYY-MM-DD; null clears it, so it follows from the payment term",
      example: "2026-12-31",
    }),
    includesTimeSpecification: z
      .boolean(timeSpecificationProblem)
      .optional()
      .openapi({ description: "Whether the PDF ends with the time specification of each line", example: true }),
    includesPeople: z.boolean(peopleProblem).optional().openapi({ description: includesPeopleDescription, example: true }),
  })
  .openapi("DraftInvoiceChange", { description: "The fields to change; a field that is left out keeps its value" });

const vatRate = z.string().openapi({ description: "A percentage with at most two decimals", example: "21" });

const taxCategory = z.enum(taxCategories).openapi({
  description:
    "The EN 16931 tax category, which follows from the invoice's tax treatment and the line's rate and is never entered: S standard, Z zero rated, E exempt, AE reverse charge, O outside the scope of tax",
  example: "S",
});

const NewDraftInvoice = z
  .object({
    clientId: z.string().openapi({ format: "uuid" }),
    from: date.openapi({ description: "The first day of the period, inclusive", example: "2026-11-01" }),
    to: date.openapi({ description: "The last day of the period, inclusive", example: "2026-11-30" }),
  })
  .openapi("NewDraftInvoice");

const status = z.enum(["draft", "finalised", "credited", "credit_note"]).openapi({
  description:
    "A draft is not final and has no invoice number; a finalised invoice has its number, its dates and its PDF, and can no longer change; a credited invoice is a finalised invoice that a credit note credits in full; a credit note is a finalised document with its own number that credits a finalised invoice",
});

const number = z.string().nullable().openapi({
  description: "The invoice number, given when the invoice is finalised, or the number of a credit note; a draft has none",
  example: "2026-0001",
});

const creditNote = z
  .object({ id: z.uuid(), number: z.string().openapi({ example: "2026-0002" }) })
  .nullable()
  .openapi({ description: "The credit note that credits this invoice; null unless the invoice is credited" });

const creditedInvoice = z
  .object({ id: z.uuid(), number: z.string().openapi({ example: "2026-0001" }), invoiceDate: date })
  .nullable()
  .openapi({ description: "The invoice this credit note credits; null unless this is a credit note" });

const client = z.object({ id: z.uuid(), name: z.string().openapi({ example: "Acme" }) });

const period = z.object({ from: date, to: date.openapi({ example: "2026-11-30" }) });

const InvoicedTimeEntry = z
  .object({
    id: z.uuid(),
    date,
    durationMinutes: z.number().openapi({ description: "The real duration of the entry", example: 82 }),
    note: z.string().nullable().openapi({ example: "Kick-off meeting" }),
    invoicedMinutes: z.number().openapi({
      description: "The minutes billed for the entry: its duration rounded as the workspace rounded when the entry was put on the draft",
      example: 90,
    }),
    person: z.string().nullable().openapi({
      description:
        'The person who did the work: their name, or their email address when they have none, followed by " (removed)" once they left the workspace or were removed; null on a credited invoice for an entry deleted before Huygen kept who did it',
      example: "Christiaan Huygens",
    }),
  })
  .openapi("InvoicedTimeEntry");

const TimeInvoiceLine = z
  .object({
    id: z.uuid(),
    kind: z.literal("time").openapi({ description: "A line made from time entries" }),
    description: z.string().openapi({ example: "Website, Design" }),
    project: z.object({ id: z.uuid(), name: z.string().openapi({ example: "Website" }) }),
    task: z
      .object({ id: z.uuid(), name: z.string().openapi({ example: "Design" }) })
      .nullable()
      .openapi({ description: "The task of the line's entries; null for entries without a task" }),
    minutes: z.number().openapi({
      description:
        "The minutes billed: the sum of the billed minutes of the line's entries until the line is changed; negative on a credit note",
      example: 150,
    }),
    rate: Money.openapi({ description: "The hourly rate billed; the rate the entries were recorded at until the line is changed" }),
    amount: Money.openapi({ description: "Minutes × rate ÷ 60, rounded half up to the cent; negative on a credit note" }),
    vatRate,
    taxCategory,
    original: z
      .object({ minutes: z.number().openapi({ example: 345 }), rate: Money })
      .nullable()
      .openapi({ description: "The minutes and rate of the line before it was first changed; null for a line that was never changed" }),
    entries: z.array(InvoicedTimeEntry).openapi({
      description: "The time entries of the line; a credited invoice keeps them, a credit note has none",
    }),
  })
  .openapi("TimeInvoiceLine");

const quantity = z.string().openapi({
  description: "A number greater than 0 and at most 1000000, with at most three decimals",
  example: "2.5",
});

const unitPrice = Money.openapi({
  description: "The price of one unit in the smallest unit of the invoice currency; a negative unit price makes the line a discount",
  example: { amount: 4950, currency: "EUR" },
});

const ManualInvoiceLine = z
  .object({
    id: z.uuid(),
    kind: z.literal("manual").openapi({ description: "A line the user added, such as a fixed fee, a licence or a discount" }),
    description: z.string().openapi({ example: "Hosting licence" }),
    quantity: quantity.openapi({
      description: "The quantity, with at most three decimals; negative on a credit note",
      example: "2.5",
    }),
    unitPrice,
    amount: Money.openapi({
      description: "Quantity × unit price, rounded half up to the cent; negative for a discount, and negated on a credit note",
    }),
    vatRate,
    taxCategory,
  })
  .openapi("ManualInvoiceLine");

const InvoiceLine = z
  .discriminatedUnion("kind", [TimeInvoiceLine, ManualInvoiceLine])
  .openapi("InvoiceLine", { description: "A time line made from time entries, or a manual line the user added" });

const Totals = z
  .object({
    subtotal: Money,
    vat: z.array(
      z.object({
        category: taxCategory,
        rate: vatRate,
        base: Money.openapi({ description: "The sum of the lines with this tax category and VAT rate" }),
        amount: Money.openapi({ description: "The VAT over the base, rounded half up to the cent" }),
      }),
    ),
    total: Money,
  })
  .openapi("Totals");

const EInvoice = z
  .object({
    format: z.enum(eInvoiceFormats).openapi({
      description: "UBL 2.1 following Peppol BIS Billing 3.0, or XRechnung 3.0 for a workspace in Germany",
    }),
    rulesVersion: z.string().openapi({ description: "The version of the Peppol BIS or XRechnung rules the XML was made for", example: "3.0.22" }),
    sha256: z.string().openapi({ description: "The SHA-256 hash of the stored XML, in hexadecimal", example: "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08" }),
  })
  .nullable()
  .openapi("EInvoice", {
    description:
      "The e-invoice made and stored when the invoice or credit note was finalised; null for a draft and for an invoice finalised before e-invoices were made",
  });

const NationalVat = z
  .object({
    amount: Money.openapi({
      description: "The VAT total of the invoice converted to the national currency, rounded half up to its smallest unit",
      example: { amount: 4618, currency: "EUR" },
    }),
    rate: z.string().openapi({
      description: "The units of the national currency for one unit of the invoice currency, to at most six decimals",
      example: "0.916254",
    }),
    ratesPerEuro: z
      .array(
        z.object({
          currency: z.string().openapi({ description: "A currency of the conversion other than the euro", example: "USD" }),
          perEuro: z.string().openapi({
            description: "The units of this currency for one euro, with the digits the ECB published or the user entered",
            example: "1.0914",
          }),
        }),
      )
      .openapi({
        description:
          "The euro rates the conversion is made with, in the ECB's direction: one for each currency other than the euro, so two for a cross rate between two currencies other than the euro",
      }),
    rateSource: z.enum(exchangeRateSources).openapi({
      description:
        "Where the rate comes from: ecb for a reference rate of the European Central Bank, manual for a rate entered by hand when Huygen had none and the ECB could not be reached",
    }),
    rateDate: date.openapi({
      description: "The day the rate was published: the last one on or before the invoice date; for a manual rate, the invoice date",
      example: "2026-12-10",
    }),
    estimate: z.boolean().openapi({
      description: "Whether the amount is an estimate: true on a draft, at the latest rate Huygen knows; false once finalising fixed it",
    }),
  })
  .nullable()
  .openapi("NationalVat", {
    description:
      "The VAT in the national currency of the workspace's EU country, stated when an invoice under standard treatment carries VAT in another currency; null otherwise. A credit note copies it, negated, from the invoice it credits",
  });

const InvoiceSend = z
  .object({
    id: z.uuid(),
    method: z.enum(["email", "peppol", "manual"]).openapi({
      description:
        "How the invoice went out: email from Huygen, delivered over Peppol, or marked as sent by the user because it went out another way",
      example: "manual",
    }),
    occurredAt: z.iso.datetime().openapi({ example: "2026-12-03T21:30:00.000Z" }),
    recipients: z.array(z.string()).openapi({ description: "The email addresses of an email send; empty for the other methods" }),
  })
  .openapi("InvoiceSend");

const progress = z.enum(invoiceProgresses).openapi({
  description:
    "Derived, not stored, on the given day: draft for a draft; paid when the invoice has a payment date; overdue when the invoice is sent, not paid and the day is after its due date; sent when the invoice or credit note has at least one send; otherwise finalised. A Peppol send counts once it is delivered. A credited invoice and a credit note are never overdue",
  example: "sent",
});

const paidOn = date.nullable().openapi({
  description: "The day the invoice was paid in full; null when it is not paid. A draft and a credit note have none",
  example: "2026-12-20",
});

const sends = z.array(InvoiceSend).openapi({
  description: "Every send, oldest first: emails, delivered Peppol sends and markings as sent. A draft has none",
});

export const Invoice = z
  .object({
    id: z.uuid(),
    status,
    number,
    creditNote,
    creditedInvoice,
    client,
    period,
    invoiceDate: date.nullable().openapi({
      description: "The chosen or, once finalised, the fixed invoice date; null for the day the draft is finalised",
    }),
    dueDate: date.nullable().openapi({
      description: "The chosen or, once finalised, the fixed due date; null when it follows from the payment term",
    }),
    includesTimeSpecification: z.boolean().openapi({ description: "Whether the PDF ends with the time specification of each line" }),
    includesPeople: z.boolean().openapi({ description: includesPeopleDescription }),
    taxTreatment: TaxTreatment.openapi({
      description:
        "How tax applies to the whole invoice. A draft takes its client's treatment when it is created and follows it while it is a draft; finalising fixes it",
    }),
    language: Language.openapi({
      description:
        "The language of the invoice. A draft takes its client's language and follows it while it is a draft; finalising fixes it; a credit note has the language of the invoice it credits",
    }),
    currency: Currency.openapi({
      description:
        "The currency of every amount on the invoice: the client's currency on a draft, fixed by finalising; a credit note has the currency of the invoice it credits",
    }),
    taxMention: z.string().nullable().openapi({
      description: "The mention the invoice carries for its tax treatment, in the invoice language; null under standard treatment",
      example: "Reverse charge",
    }),
    vatNumbers: z
      .object({
        seller: z.string().nullable().openapi({ example: "NL123456789B01" }),
        client: z.string().nullable().openapi({ example: "BE0123456789" }),
      })
      .openapi({ description: "The VAT numbers of the workspace and of the client, as they are now; null when not filled in" }),
    paymentTermDays: z.int().openapi({ description: "The client's payment term in days, or else the workspace's", example: 30 }),
    datesThatApply: z
      .object({ invoiceDate: date, dueDate: date.openapi({ example: "2026-12-31" }) })
      .openapi({
        description:
          "The chosen dates, or else today as the invoice date and the invoice date plus the payment term as the due date",
      }),
    laterInvoice: z
      .object({ number: z.string().openapi({ example: "2026-0011" }), invoiceDate: date })
      .nullable()
      .openapi({
        description:
          "For a draft: the last invoice or credit note of the series the draft would be numbered in, when its invoice date is later than the date that applies to the draft; otherwise null. Finalising is never blocked",
      }),
    lines: z.array(InvoiceLine),
    taxName: z.string().openapi({
      description:
        "The name of the tax used in the totals: for a draft, the word for the tax in the invoice language when the workspace is in the EU and otherwise the workspace's tax name; for an invoice or credit note, the one fixed at finalising",
      example: "VAT",
    }),
    totals: Totals,
    nationalVat: NationalVat,
    eInvoice: EInvoice,
    progress,
    paidOn,
    sends,
    eInvoiceFormat: z.enum(eInvoiceFormats).openapi({
      description: "The e-invoice format of this invoice: the stored one once finalised, else the one the workspace's country gives",
    }),
    sellerContactMissing: z.boolean().openapi({
      description: "Whether the workspace lacks its contact name, phone or e-mail, which an XRechnung needs",
    }),
  })
  .openapi("Invoice");

const InvoiceSummary = z
  .object({
    id: z.uuid(),
    status,
    number,
    client,
    period,
    invoiceDate: date.nullable().openapi({
      description: "The chosen or, once finalised, the fixed invoice date; null for a draft without a chosen one",
    }),
    language: Language.openapi({ description: "The language of the invoice, in whose usual notation its amounts are written" }),
    currency: Currency.openapi({ description: "The currency of the invoice; totals of invoices in different currencies are never added up" }),
    total: Money,
    progress,
    paidOn,
    sends,
    peppolStatus: PeppolSendStatus.nullable().openapi({
      description: "The status of the last Peppol send event; null when never sent over Peppol",
      example: "delivered",
    }),
  })
  .openapi("InvoiceSummary");

const NewInvoiceLine = z
  .object({
    description: z.string().openapi({ example: "Hosting licence" }),
    quantity,
    unitPrice,
    vatRate: vatRate.optional().openapi({
      description:
        "A percentage with at most two decimals; the workspace's VAT rate when left out. Under any tax treatment but standard every line has rate 0, which cannot be changed",
    }),
  })
  .openapi("NewInvoiceLine");

const InvoiceLineChange = z
  .object({
    description: z.string().optional().openapi({ example: "Website redesign" }),
    duration: z
      .string()
      .optional()
      .openapi({ description: "The hours billed, as h:mm or decimal hours, at most 10000; for a time line", example: "5:20" }),
    rate: Money.optional().openapi({ description: "The hourly rate billed; for a time line" }),
    quantity: quantity.optional().openapi({ description: "The quantity, with at most three decimals; for a manual line" }),
    unitPrice: unitPrice.optional().openapi({ description: "The price of one unit; for a manual line, and negative for a discount" }),
    vatRate: vatRate.optional().openapi({
      description: "A percentage with at most two decimals. Under any tax treatment but standard every line has rate 0, which cannot be changed",
    }),
  })
  .openapi("InvoiceLineChange", { description: "The fields to change; a field left out keeps its value" });

const LineOrder = z
  .object({
    lineIds: z.array(z.string().openapi({ format: "uuid" })).openapi({ description: "Every line of the draft once, in the new order" }),
  })
  .openapi("LineOrder");

const invoiceId = z.string().openapi({ format: "uuid" });

const lineParams = z.object({ id: invoiceId, lineId: z.string().openapi({ format: "uuid" }) });

const draftRefusals = {
  404: { description: "The workspace has no such invoice, or the invoice has no such line", content: json(Problem) },
  409: { description: "The invoice is finalised and cannot be changed", content: json(Problem) },
} as const;

function lineRepresentationOf(line: DomainInvoiceLine & { id: string }) {
  const vatRate = vatRateFromBasisPoints(line.vatRate);
  if (line.kind === "manual") return { ...line, quantity: quantityFromThousandths(line.quantity), vatRate };
  return { ...line, vatRate };
}

type OptionalInRepresentation = "laterInvoice" | "eInvoice" | "sends" | "progress" | "paidOn";

function sendsRepresentationOf(sends: DomainInvoiceSend[]) {
  return sends.map((send) => ({ ...send, occurredAt: send.occurredAt.toISOString() }));
}

function nationalVatRepresentationOf(nationalVat: DomainNationalVat | null, estimate: boolean) {
  if (!nationalVat) return null;
  const { amount, rate } = nationalVat;
  return { amount, rate: unitRateOf(rate), ratesPerEuro: ratesPerEuroOf(rate), rateSource: rate.source, rateDate: rate.date, estimate };
}

export function invoiceRepresentationOf(
  invoice: Omit<InvoiceWithDates, OptionalInRepresentation> & Partial<Pick<InvoiceWithDates, OptionalInRepresentation>>,
) {
  return {
    ...invoice,
    nationalVat: nationalVatRepresentationOf(invoice.nationalVat, invoice.status === "draft"),
    laterInvoice: invoice.laterInvoice ?? null,
    eInvoice: invoice.eInvoice ?? null,
    sends: sendsRepresentationOf(invoice.sends ?? []),
    progress: invoice.progress ?? (invoice.status === "draft" ? "draft" : "finalised"),
    paidOn: invoice.paidOn ?? null,
    lines: invoice.lines.map(lineRepresentationOf),
    totals: {
      ...invoice.totals,
      vat: invoice.totals.vat.map((vat) => ({ ...vat, rate: vatRateFromBasisPoints(vat.rate) })),
    },
  };
}

export const InvoiceList = z.object({ invoices: z.array(InvoiceSummary) });

export async function invoiceList(database: Database, actor: Actor, filter: InvoiceFilter, today: string | undefined) {
  const invoices = await listInvoices(database, actor, filter, today);
  return { invoices: invoices.map((invoice) => ({ ...invoice, sends: sendsRepresentationOf(invoice.sends) })) };
}

export async function invoiceDetail(
  database: Database,
  actor: Actor,
  id: string,
  today: string | undefined,
  fetchReferenceRates: FetchReferenceRates,
) {
  return invoiceRepresentationOf(await getInvoice(database, actor, id, today, fetchReferenceRates));
}

const list = createRoute({
  method: "get",
  path: "/v1/invoices",
  summary:
    "List the invoices of the workspace, newest first, with status, progress, number, client, period, invoice date and total; optionally only the open or the overdue ones",
  request: {
    query: progressDay.extend({
      progress: z.enum(progressFilters).optional().openapi({
        description:
          "open keeps the invoices that are sent and not paid, overdue or not; overdue keeps those that are sent, not paid and past their due date. Credited invoices and credit notes are never open or overdue",
        example: "overdue",
      }),
    }),
  },
  responses: {
    200: { description: "The invoices", content: json(InvoiceList) },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const create = createRoute({
  method: "post",
  path: "/v1/invoices",
  summary:
    "Create a draft invoice for a client from every time entry of its projects in the period that is not on an invoice yet; it is not sent",
  request: { query: today, body: { content: json(NewDraftInvoice), required: true } },
  responses: {
    201: { description: "The draft invoice; its time entries can no longer be changed", content: json(Invoice) },
    409: { description: "The client has no uninvoiced time in the period; no draft was created", content: json(Problem) },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const show = createRoute({
  method: "get",
  path: "/v1/invoices/{id}",
  summary: "Show an invoice with its dates, its lines, the time entries of each line, and the totals",
  request: { params: z.object({ id: z.string().openapi({ format: "uuid" }) }), query: today },
  responses: {
    200: { description: "The invoice", content: json(Invoice) },
    404: { description: "The workspace has no such invoice", content: json(Problem) },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const change = createRoute({
  method: "patch",
  path: "/v1/invoices/{id}",
  summary: "Set or clear the invoice date and due date of a draft, and choose whether its PDF includes the time specification",
  request: {
    params: z.object({ id: z.string().openapi({ format: "uuid" }) }),
    query: today,
    body: { content: json(DraftInvoiceChange), required: true },
  },
  responses: {
    200: { description: "The changed draft", content: json(Invoice) },
    404: { description: "The workspace has no such invoice", content: json(Problem) },
    409: { description: "The invoice is finalised and cannot be changed", content: json(Problem) },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const Finalisation = z
  .object({
    manualRate: z
      .record(z.string(), z.string({ error: "Enter 1 EUR in each currency as a positive number, such as 1.0914." }))
      .optional()
      .openapi({
        description:
          "The rate to use only when Huygen has no ECB reference rate for the invoice date and cannot get one from the ECB: for each currency of the conversion other than EUR, the units of that currency for one euro, as a positive number with a point or comma before the decimals. The invoice stores it with source manual and the invoice date",
        example: { USD: "1.0914" },
      }),
  })
  .openapi("Finalisation", { description: "Leave the body out, or empty, to finalise at the ECB reference rate" });

const NoExchangeRateProblem = Problem.extend({
  currencies: z.array(Currency).openapi({
    description: "The currencies to give a rate for in manualRate, as the units of each for one euro",
    example: ["USD"],
  }),
}).openapi("NoExchangeRateProblem");

const finalise = createRoute({
  method: "post",
  path: "/v1/invoices/{id}/finalise",
  summary:
    "Finalise a draft: it gets the next number of the series of its invoice date's year, its invoice date and due date are fixed, and its PDF is made and stored; from then on it cannot be changed or deleted and its time entries stay locked. It is not sent",
  request: {
    params: z.object({ id: z.string().openapi({ format: "uuid" }) }),
    query: today,
    body: { content: json(Finalisation) },
  },
  responses: {
    200: { description: "The finalised invoice", content: json(Invoice) },
    404: { description: "The workspace has no such invoice", content: json(Problem) },
    409: { description: "The invoice is already finalised, or it is reverse charge and the client has no VAT number", content: json(Problem) },
    503: {
      description:
        "The VAT must also be stated in the national currency, but Huygen has no ECB reference rate for the invoice date and cannot get one from the ECB. Finalise again with a manualRate in the currencies named",
      content: json(NoExchangeRateProblem),
    },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const credit = createRoute({
  method: "post",
  path: "/v1/invoices/{id}/credit",
  summary:
    "Credit a finalised invoice in full: a credit note is made with the next number of the series of today's year, today as its date, a reference to the invoice and the invoice's lines with negative minutes and amounts, and its PDF is made and stored. The invoice is credited and keeps its lines and the time entries they held, while those entries are freed to be changed and invoiced again. An invoice can be credited once. Nothing is sent",
  request: {
    params: z.object({ id: z.string().openapi({ format: "uuid" }) }),
    query: z.object({
      today: date.optional().openapi({
        description: "The user's local date, which is the credit note's date. When left out, today's date in UTC is used.",
        example: "2026-12-10",
      }),
    }),
  },
  responses: {
    201: { description: "The credit note", content: json(Invoice) },
    404: { description: "The workspace has no such invoice", content: json(Problem) },
    409: {
      description: "The invoice is a draft or a credit note, or it is already credited",
      content: json(Problem),
    },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const markSent = createRoute({
  method: "post",
  path: "/v1/invoices/{id}/sends",
  summary:
    "Mark a finalised invoice or credit note as sent, because it went out another way than from Huygen. It adds a send with method manual, now; marking again adds another send. Nothing is sent",
  request: { params: z.object({ id: invoiceId }), query: today },
  responses: {
    201: { description: "The invoice with its new send", content: json(Invoice) },
    404: { description: "The workspace has no such invoice", content: json(Problem) },
    409: { description: "The invoice is a draft", content: json(Problem) },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const InvoiceEmail = z
  .object({
    recipients: z.array(z.string()).openapi({
      description: "The client's invoice email addresses, which the email goes to unless the send names others",
      example: ["finance@acme.example"],
    }),
    from: z
      .object({
        name: z.string().nullable().openapi({ description: "The workspace's name", example: "Gent Studio BV" }),
        address: z.string().openapi({ description: "The sending address of this server", example: "invoices@huygen.example" }),
      })
      .openapi({ description: "The sender of the email" }),
    replyTo: z.string().nullable().openapi({
      description: "The workspace's invoice email address, which replies go to",
      example: "billing@gentstudio.example",
    }),
    subject: z.string().openapi({ example: "Invoice 2026-0001 from Gent Studio BV" }),
    text: z.string().openapi({
      description: "The text in the invoice language, without an extra line; an extra line becomes its own paragraph before the closing",
    }),
    attachments: z.array(z.string()).openapi({
      description: "The file names of the attachments: the stored PDF, and the stored e-invoice when the client has it turned on",
      example: ["Invoice-2026-0001.pdf"],
    }),
  })
  .openapi("InvoiceEmail");

const InvoiceEmailSend = z
  .object({
    recipients: z.array(z.string()).openapi({
      description: "The email addresses to send to, at least one; they may differ from the client's, which do not change",
      example: ["finance@acme.example"],
    }),
    extraLine: z.string().nullish().openapi({
      description: "One line of your own, at most 500 characters, added as its own paragraph before the closing",
      example: "Thank you for the November work.",
    }),
  })
  .openapi("InvoiceEmailSend");

const emailNotConfigured = "The workspace has no such invoice, or email is not set up on this server";

const showEmail = createRoute({
  method: "get",
  path: "/v1/invoices/{id}/email",
  summary:
    "Show the email of a finalised invoice or credit note before it is sent: the client's invoice email addresses, the sender, the subject and text in the invoice language, and the attachments",
  request: { params: z.object({ id: invoiceId }) },
  responses: {
    200: { description: "The email that would be sent", content: json(InvoiceEmail) },
    404: { description: emailNotConfigured, content: json(Problem) },
    409: { description: "The invoice is a draft", content: json(Problem) },
    ...unauthenticated,
    ...forbidden,
  },
});

const sendEmail = createRoute({
  method: "post",
  path: "/v1/invoices/{id}/email",
  summary:
    "Email a finalised invoice or credit note to the recipients, from this server's sending address in the workspace's name, with replies to the workspace's invoice email address. The stored PDF is attached, and the stored e-invoice when the client has it turned on. A sent email adds a send with method email and its recipients; it can be sent again at any time",
  request: { params: z.object({ id: invoiceId }), query: today, body: { content: json(InvoiceEmailSend), required: true } },
  responses: {
    201: { description: "The invoice with its new send", content: json(Invoice) },
    404: { description: emailNotConfigured, content: json(Problem) },
    409: { description: "The invoice is a draft", content: json(Problem) },
    502: { description: "The mail server did not take the email; no send was added. The error says why", content: json(Problem) },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const Payment = z
  .object({
    paidOn: z
      .string({ error: "Give the payment date, such as 2026-12-10." })
      .openapi({ description: "A calendar date as YYYY-MM-DD", example: "2026-12-20" }),
  })
  .openapi("Payment", { description: "The day the invoice was paid in full; there are no partial payments" });

const paymentRefusals = {
  404: { description: "The workspace has no such invoice", content: json(Problem) },
  409: { description: "The invoice is a draft or a credit note, which has no payment", content: json(Problem) },
} as const;

const pay = createRoute({
  method: "put",
  path: "/v1/invoices/{id}/payment",
  summary:
    "Mark a finalised invoice as paid in full on the payment date, or change that date. A paid invoice is never overdue. A draft or a credit note cannot be paid",
  request: { params: z.object({ id: invoiceId }), query: progressDay, body: { content: json(Payment), required: true } },
  responses: {
    200: { description: "The paid invoice", content: json(Invoice) },
    ...paymentRefusals,
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const unpay = createRoute({
  method: "delete",
  path: "/v1/invoices/{id}/payment",
  summary: "Clear the payment date of a finalised invoice, so it is no longer paid",
  request: { params: z.object({ id: invoiceId }), query: progressDay },
  responses: {
    200: { description: "The invoice, no longer paid", content: json(Invoice) },
    ...paymentRefusals,
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const pdf = createRoute({
  method: "get",
  path: "/v1/invoices/{id}/pdf",
  summary:
    "Download an invoice as a PDF in English: seller, client, invoice number, invoice date, due date, period, lines, VAT, total and a request to pay by the due date, ending with the time specification of each line unless the invoice leaves it out. A draft is made anew and marked as a draft; a finalised invoice is always the exact file stored when it was finalised. A credit note says CREDIT NOTE, names the invoice it credits with its number and date, has no due date and no request to pay, and is always the exact file stored when it was made",
  request: { params: z.object({ id: z.string().openapi({ format: "uuid" }) }), query: today },
  responses: {
    200: {
      description: "The invoice as a PDF, sent as an attachment",
      content: { "application/pdf": { schema: z.string().openapi({ format: "binary" }) } },
    },
    404: { description: "The workspace has no such invoice", content: json(Problem) },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const xml = createRoute({
  method: "get",
  path: "/v1/invoices/{id}/xml",
  summary:
    "Download the e-invoice of a finalised invoice or credit note: UBL 2.1 following Peppol BIS Billing 3.0, or XRechnung 3.0 for a workspace in Germany, always the exact bytes stored when it was finalised, with the hash the invoice shows. A draft has none, and neither has an invoice finalised before e-invoices were made. When the workspace or the client has no Peppol identifier, the XML has no electronic address for it: it can be downloaded but not sent over Peppol",
  request: { params: z.object({ id: z.string().openapi({ format: "uuid" }) }) },
  responses: {
    200: {
      description: "The e-invoice as XML, sent as an attachment",
      content: { "application/xml": { schema: z.string().openapi({ format: "binary" }) } },
    },
    404: { description: "The workspace has no such invoice, or the invoice has no e-invoice", content: json(Problem) },
    ...unauthenticated,
    ...forbidden,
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
    409: { description: "The invoice is finalised and cannot be deleted", content: json(Problem) },
    ...unauthenticated,
    ...forbidden,
  },
});

const addLine = createRoute({
  method: "post",
  path: "/v1/invoices/{id}/lines",
  summary:
    "Add a manual line to the end of a draft, such as a fixed fee, a licence or a discount, with a description, a quantity, a unit price and a VAT rate; a negative unit price lowers the subtotal and the VAT of its rate. It is not part of the time specification",
  request: { params: z.object({ id: invoiceId }), query: today, body: { content: json(NewInvoiceLine), required: true } },
  responses: {
    201: { description: "The draft with the added line", content: json(Invoice) },
    404: { description: "The workspace has no such invoice", content: json(Problem) },
    409: { description: "The invoice is finalised and cannot be changed", content: json(Problem) },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const changeLine = createRoute({
  method: "patch",
  path: "/v1/invoices/{id}/lines/{lineId}",
  summary:
    "Change the description and VAT rate of a line of a draft, the hours and rate of a time line, or the quantity and unit price of a manual line; the amount and totals follow. A changed time line keeps its time entries and records the hours and rate it had before its first change",
  request: {
    params: lineParams,
    query: today,
    body: { content: json(InvoiceLineChange), required: true },
  },
  responses: {
    200: { description: "The draft with the changed line", content: json(Invoice) },
    ...draftRefusals,
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const deleteLine = createRoute({
  method: "delete",
  path: "/v1/invoices/{id}/lines/{lineId}",
  summary:
    "Delete a line of a draft; its time entries are no longer on an invoice and can be changed, deleted and put on a new draft. The last line cannot be deleted; delete the draft instead",
  request: { params: lineParams, query: today },
  responses: {
    200: { description: "The draft without the line", content: json(Invoice) },
    404: draftRefusals[404],
    409: { description: "The invoice is finalised, or the line is its last", content: json(Problem) },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const takeTimeEntryOff = createRoute({
  method: "delete",
  path: "/v1/invoices/{id}/time-entries/{timeEntryId}",
  summary:
    "Take a time entry off a draft; it is no longer on an invoice and can be changed, deleted and put on a new draft. A line that was never changed recalculates its hours and amount, and goes when its last entry does; a changed line keeps its values",
  request: { params: z.object({ id: invoiceId, timeEntryId: z.string().openapi({ format: "uuid" }) }), query: today },
  responses: {
    200: { description: "The draft without the time entry", content: json(Invoice) },
    404: { description: "The workspace has no such invoice, or the time entry is not on it", content: json(Problem) },
    409: {
      description: "The invoice is finalised, or the entry is the last of the last line",
      content: json(Problem),
    },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const orderLines = createRoute({
  method: "put",
  path: "/v1/invoices/{id}/line-order",
  summary: "Put the lines of a draft in a new order, which the app and the PDF keep",
  request: { params: z.object({ id: invoiceId }), query: today, body: { content: json(LineOrder), required: true } },
  responses: {
    200: { description: "The draft with its lines in the new order", content: json(Invoice) },
    ...draftRefusals,
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

export function invoiceRoutes(database: Database, fetchReferenceRates: FetchReferenceRates, emailTransport: EmailTransport | null) {
  return createRouter()
    .openapi(list, async (c) => {
      const { progress, today } = c.req.valid("query");
      return c.json(await invoiceList(database, c.get("actor"), { progress }, today), 200);
    })
    .openapi(create, async (c) => {
      const draft = await createDraftInvoice(database, c.get("actor"), c.req.valid("json"), c.req.valid("query").today);
      return c.json(invoiceRepresentationOf(draft), 201);
    })
    .openapi(show, async (c) => {
      const { id } = c.req.valid("param");
      return c.json(await invoiceDetail(database, c.get("actor"), id, c.req.valid("query").today, fetchReferenceRates), 200);
    })
    .openapi(change, async (c) => {
      const { id } = c.req.valid("param");
      const draft = await changeDraftInvoice(database, c.get("actor"), id, c.req.valid("json"), c.req.valid("query").today);
      return c.json(invoiceRepresentationOf(draft), 200);
    })
    .openapi(finalise, async (c) => {
      const { id } = c.req.valid("param");
      const { manualRate } = c.req.valid("json");
      const { today } = c.req.valid("query");
      const invoice = await finaliseInvoice(database, c.get("actor"), id, renderInvoicePdf, today, fetchReferenceRates, manualRate);
      return c.json(invoiceRepresentationOf(invoice), 200);
    })
    .openapi(credit, async (c) => {
      const { id } = c.req.valid("param");
      const creditNote = await creditInvoice(database, c.get("actor"), id, renderInvoicePdf, c.req.valid("query").today);
      return c.json(invoiceRepresentationOf(creditNote), 201);
    })
    .openapi(markSent, async (c) => {
      const invoice = await markInvoiceAsSent(database, c.get("actor"), c.req.valid("param").id, c.req.valid("query").today);
      return c.json(invoiceRepresentationOf(invoice), 201);
    })
    .openapi(showEmail, async (c) => {
      return c.json(await getInvoiceEmail(database, c.get("actor"), c.req.valid("param").id, emailTransport), 200);
    })
    .openapi(sendEmail, async (c) => {
      const { id } = c.req.valid("param");
      const invoice = await emailInvoice(database, c.get("actor"), id, c.req.valid("json"), emailTransport, c.req.valid("query").today);
      return c.json(invoiceRepresentationOf(invoice), 201);
    })
    .openapi(pay, async (c) => {
      const { id } = c.req.valid("param");
      const invoice = await markInvoiceAsPaid(database, c.get("actor"), id, c.req.valid("json"), c.req.valid("query").today);
      return c.json(invoiceRepresentationOf(invoice), 200);
    })
    .openapi(unpay, async (c) => {
      const invoice = await clearInvoicePayment(database, c.get("actor"), c.req.valid("param").id, c.req.valid("query").today);
      return c.json(invoiceRepresentationOf(invoice), 200);
    })
    .openapi(pdf, async (c) => {
      const { id } = c.req.valid("param");
      const { invoice, content } = await getInvoicePdf(database, c.get("actor"), id, renderInvoicePdf, c.req.valid("query").today);
      return c.body(content, 200, {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="${fileNameOf(invoice, "pdf")}"`,
      });
    })
    .openapi(xml, async (c) => {
      const { invoice, content } = await getInvoiceXml(database, c.get("actor"), c.req.valid("param").id);
      return c.body(content, 200, {
        "content-type": "application/xml",
        "content-disposition": `attachment; filename="${fileNameOf(invoice, "xml")}"`,
      });
    })
    .openapi(remove, async (c) => {
      await deleteDraftInvoice(database, c.get("actor"), c.req.valid("param").id);
      return c.body(null, 204);
    })
    .openapi(addLine, async (c) => {
      const { id } = c.req.valid("param");
      const invoice = await addDraftInvoiceLine(database, c.get("actor"), id, c.req.valid("json"), c.req.valid("query").today);
      return c.json(invoiceRepresentationOf(invoice), 201);
    })
    .openapi(changeLine, async (c) => {
      const { id, lineId } = c.req.valid("param");
      const { today } = c.req.valid("query");
      const invoice = await changeDraftInvoiceLine(database, c.get("actor"), id, lineId, c.req.valid("json"), today);
      return c.json(invoiceRepresentationOf(invoice), 200);
    })
    .openapi(deleteLine, async (c) => {
      const { id, lineId } = c.req.valid("param");
      const invoice = await deleteDraftInvoiceLine(database, c.get("actor"), id, lineId, c.req.valid("query").today);
      return c.json(invoiceRepresentationOf(invoice), 200);
    })
    .openapi(takeTimeEntryOff, async (c) => {
      const { id, timeEntryId } = c.req.valid("param");
      const invoice = await takeTimeEntryOffDraft(database, c.get("actor"), id, timeEntryId, c.req.valid("query").today);
      return c.json(invoiceRepresentationOf(invoice), 200);
    })
    .openapi(orderLines, async (c) => {
      const { lineIds } = c.req.valid("json");
      const { id } = c.req.valid("param");
      const invoice = await reorderDraftInvoiceLines(database, c.get("actor"), id, lineIds, c.req.valid("query").today);
      return c.json(invoiceRepresentationOf(invoice), 200);
    });
}
