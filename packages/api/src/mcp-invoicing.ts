import { createDraftInvoice, markInvoiceAsPaid, type Actor, type Database } from "@huygen/domain";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { toolResult } from "./mcp-result";
import { invoiceText } from "./mcp-texts";
import { Invoice, invoiceRepresentationOf } from "./routes/invoices";

export const invoiceId = z.string().describe("The id of the invoice, as list_invoices gives it");

export function userToday(what: string) {
  return z
    .string()
    .optional()
    .describe(`The user's local date as YYYY-MM-DD, ${what}. When left out, today's date in UTC is used.`);
}

export function registerInvoicingTools(server: McpServer, database: Database, actor: Actor) {
  server.registerTool(
    "create_invoice_draft",
    {
      title: "Create a draft invoice",
      description:
        "Makes a draft invoice for a client of the time that a draft would take in a period, as the app does: one line per project, task and rate, at the client's tax treatment, language and currency. It returns the draft with its lines and totals. A draft is never finalised or sent by this tool; it can still be changed in the app.",
      inputSchema: z.object({
        clientId: z.string().describe("The client, as list_clients gives it"),
        from: z.string().describe("The first day of the period as YYYY-MM-DD"),
        to: z.string().describe("The last day of the period as YYYY-MM-DD"),
        today: userToday("from which the invoice date and due date that apply follow"),
      }),
      outputSchema: Invoice,
    },
    ({ today, ...period }) =>
      toolResult(async () => invoiceRepresentationOf(await createDraftInvoice(database, actor, period, today)), invoiceText),
  );

  server.registerTool(
    "mark_invoice_paid",
    {
      title: "Mark an invoice as paid",
      description:
        "Marks a finalised invoice as paid in full on a payment date, or changes that date. A paid invoice is never overdue. A draft or a credit note cannot be paid. It moves no money, and the payment date can be cleared in the app.",
      inputSchema: z.object({
        invoiceId,
        paidOn: z.string().describe("The day the invoice was paid in full, as YYYY-MM-DD"),
        today: userToday("on which an invoice is overdue from the day after its due date"),
      }),
      outputSchema: Invoice,
    },
    ({ invoiceId, paidOn, today }) =>
      toolResult(async () => invoiceRepresentationOf(await markInvoiceAsPaid(database, actor, invoiceId, { paidOn }, today)), invoiceText),
  );
}
