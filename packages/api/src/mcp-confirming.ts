import {
  confirmationMinutesValid,
  creditConfirmedInvoice,
  deleteConfirmedTimeEntry,
  finaliseConfirmedInvoice,
  previewInvoiceCredit,
  previewInvoiceFinalisation,
  previewTimeEntryDeletion,
  type Actor,
  type ConfirmationCode,
  type Database,
  type FetchReferenceRates,
} from "@huygen/domain";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { formatDate, formatMoney } from "./format";
import { toolResult } from "./mcp-result";
import { invoiceId, userToday } from "./mcp-schemas";
import { whatAndWhen } from "./mcp-writing";
import { renderInvoicePdf } from "./pdf/invoice-pdf";
import { Invoice, invoiceRepresentationOf } from "./routes/invoices";
import { Money, TimeEntry } from "./schemas";

type ShownEntry = z.infer<typeof TimeEntry>;

export const confirming = { destructiveHint: true, readOnlyHint: false };

export const confirmationCode = z
  .string()
  .optional()
  .describe("The confirmation code a call without it returned; leave it out to get a preview and a code, which changes nothing");

export const IssuedConfirmation = z.object({
  code: z.string().describe("The code that confirms this one preview"),
  expiresAt: z.string().describe(`When the code expires, ${confirmationMinutesValid} minutes after the preview`),
});

const DeletedTimeEntry = z.object({
  deleted: z.boolean().describe("Whether the time entry is deleted; false for a preview"),
  timeEntry: TimeEntry,
  confirmation: IssuedConfirmation.optional().describe("The code to confirm the deletion with; only in a preview"),
});

function entryText(entry: ShownEntry) {
  return entry.note ? `${whatAndWhen(entry)}, note "${entry.note}"` : whatAndWhen(entry);
}

interface ConfirmationWords {
  tool: string;
  verb: string;
  done: string;
}

function confirmText({ tool, verb, done }: ConfirmationWords, { code }: ConfirmationCode) {
  return `Nothing has been ${done} yet. To ${verb} it, ask the user and call ${tool} again with the confirmation code ${code} within ${confirmationMinutesValid} minutes.`;
}

const deletionWords = { tool: "delete_time_entry", verb: "delete", done: "deleted" };
const finalisationWords = { tool: "finalise_invoice", verb: "finalise", done: "finalised" };
const creditWords = { tool: "credit_invoice", verb: "credit", done: "credited" };

const InvoiceClient = z.object({ id: z.string(), name: z.string() });

const Finalisation = z.object({
  invoiceId: z.string(),
  client: InvoiceClient,
  number: z.string().describe("The invoice number the draft gets, or got, when it is finalised"),
  invoiceDate: z.string().describe("The invoice date, fixed by finalising"),
  dueDate: z.string().describe("The due date, fixed by finalising"),
  total: Money.describe("The total including tax"),
});

const FinalisedInvoice = z.object({
  finalised: z.boolean().describe("Whether the invoice is finalised; false for a preview"),
  finalisation: Finalisation,
  invoice: Invoice.optional().describe("The finalised invoice; not in a preview"),
  confirmation: IssuedConfirmation.optional().describe("The code to confirm the finalisation with; only in a preview"),
});

function finalisationText({ number, client, invoiceDate, dueDate, total }: z.infer<typeof Finalisation>) {
  return `invoice ${number} for ${client.name}, dated ${formatDate(invoiceDate)}, due ${formatDate(dueDate)}, total ${formatMoney(total)}`;
}

const Credit = z.object({
  invoice: z
    .object({ id: z.string(), number: z.string(), invoiceDate: z.string(), client: InvoiceClient })
    .describe("The finalised invoice the credit note credits in full"),
  number: z.string().describe("The number the credit note gets, or got"),
  date: z.string().describe("The credit note's date"),
  total: Money.describe("The credit note's total including tax, negative"),
});

const CreditedInvoice = z.object({
  credited: z.boolean().describe("Whether the invoice is credited; false for a preview"),
  credit: Credit,
  creditNote: Invoice.optional().describe("The credit note; not in a preview"),
  confirmation: IssuedConfirmation.optional().describe("The code to confirm the credit with; only in a preview"),
});

function creditedInvoiceText({ invoice }: z.infer<typeof Credit>) {
  return `invoice ${invoice.number} of ${formatDate(invoice.invoiceDate)} for ${invoice.client.name}`;
}

function creditNoteText({ number, date, total }: z.infer<typeof Credit>) {
  return `credit note ${number}, dated ${formatDate(date)}, total ${formatMoney(total)}`;
}

const manualRate = z
  .record(z.string(), z.string())
  .optional()
  .describe(
    "Only when the tool says Huygen has no ECB reference rate for the invoice date: for each currency it names, the units of that currency for one euro, such as { \"USD\": \"1.0914\" }. Give the same rate in the preview and in the confirming call",
  );

export function registerConfirmingTools(server: McpServer, database: Database, actor: Actor, fetchReferenceRates: FetchReferenceRates) {
  server.registerTool(
    "delete_time_entry",
    {
      title: "Delete a time entry",
      description:
        `Deletes a time entry of the user, or for the owner and admins of anyone in the workspace, in two steps because it cannot be undone. Called without a confirmation code it changes nothing and returns a preview of the entry with a code. Called again with that code within ${confirmationMinutesValid} minutes it deletes the entry. A code works once, for this one entry, and is refused when the entry changed after the preview. A time entry on an invoice can no longer be deleted.`,
      inputSchema: z.object({ timeEntryId: z.string().describe("The time entry to delete"), confirmationCode }),
      outputSchema: DeletedTimeEntry,
      annotations: confirming,
    },
    ({ timeEntryId, confirmationCode }) =>
      confirmationCode === undefined
        ? toolResult(
            async () => ({ deleted: false, ...(await previewTimeEntryDeletion(database, actor, timeEntryId)) }),
            ({ timeEntry, confirmation }) =>
              `Deleting this time entry cannot be undone: ${entryText(timeEntry)}. ${confirmText(deletionWords, confirmation)}`,
          )
        : toolResult(
            async () => ({ deleted: true, timeEntry: await deleteConfirmedTimeEntry(database, actor, timeEntryId, confirmationCode) }),
            ({ timeEntry }) => `Deleted the time entry of ${entryText(timeEntry)}.`,
          ),
  );

  server.registerTool(
    "finalise_invoice",
    {
      title: "Finalise an invoice",
      description: `Finalises a draft invoice, in two steps because it cannot be undone: the draft gets the next invoice number, its invoice date and due date are fixed and its PDF and e-invoice are made, after which it can no longer be changed or deleted. Called without a confirmation code it changes nothing and returns a preview of the number, the invoice date, the due date and the total with a code. Called again with that code within ${confirmationMinutesValid} minutes it finalises the draft. A code works once, for this one draft, and is refused when the draft, its dates or the number it would get changed after the preview. It never sends the invoice.`,
      inputSchema: z.object({
        invoiceId,
        today: userToday("which is the invoice date when the draft has none chosen"),
        manualRate,
        confirmationCode,
      }),
      outputSchema: FinalisedInvoice,
      annotations: confirming,
    },
    ({ invoiceId, today, manualRate, confirmationCode }) =>
      confirmationCode === undefined
        ? toolResult(
            async () => ({ finalised: false, ...(await previewInvoiceFinalisation(database, actor, invoiceId, today, fetchReferenceRates, manualRate)) }),
            ({ finalisation, confirmation }) =>
              `Finalising this draft cannot be undone: it becomes ${finalisationText(finalisation)}. ${confirmText(finalisationWords, confirmation)}`,
          )
        : toolResult(
            async () => {
              const { finalisation, invoice } = await finaliseConfirmedInvoice(
                database,
                actor,
                invoiceId,
                confirmationCode,
                renderInvoicePdf,
                today,
                fetchReferenceRates,
                manualRate,
              );
              return { finalised: true, finalisation, invoice: invoiceRepresentationOf(invoice) };
            },
            ({ finalisation }) => `Finalised ${finalisationText(finalisation)}. It has not been sent.`,
          ),
  );

  server.registerTool(
    "credit_invoice",
    {
      title: "Credit an invoice",
      description: `Credits a finalised invoice in full, in two steps because it cannot be undone: a credit note is made with the next number, the user's date and the invoice's lines negated, and the invoice's time entries are freed to be changed and invoiced again. An invoice can be credited once. Called without a confirmation code it changes nothing and returns a preview of the credit note's number, date and amount and the invoice it credits, with a code. Called again with that code within ${confirmationMinutesValid} minutes it credits the invoice. A code works once, for this one invoice, and is refused when the invoice or the credit note's number changed after the preview. It never sends the credit note.`,
      inputSchema: z.object({ invoiceId, today: userToday("which is the credit note's date"), confirmationCode }),
      outputSchema: CreditedInvoice,
      annotations: confirming,
    },
    ({ invoiceId, today, confirmationCode }) =>
      confirmationCode === undefined
        ? toolResult(
            async () => ({ credited: false, ...(await previewInvoiceCredit(database, actor, invoiceId, today)) }),
            ({ credit, confirmation }) =>
              `Crediting ${creditedInvoiceText(credit)} cannot be undone: it makes ${creditNoteText(credit)}, and frees the invoice's time entries to be invoiced again. ${confirmText(creditWords, confirmation)}`,
          )
        : toolResult(
            async () => {
              const { credit, creditNote } = await creditConfirmedInvoice(database, actor, invoiceId, confirmationCode, renderInvoicePdf, today);
              return { credited: true, credit, creditNote: invoiceRepresentationOf(creditNote) };
            },
            ({ credit }) => `Credited ${creditedInvoiceText(credit)} with ${creditNoteText(credit)}. It has not been sent.`,
          ),
  );
}
