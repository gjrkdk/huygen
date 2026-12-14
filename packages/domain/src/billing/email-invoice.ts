import { inWorkspace, type Database, type Transaction } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { todayInUtc } from "../calendar-date";
import { isEmailAddress } from "../email-address";
import type { Actor } from "../identity/identity";
import { invoiceEmailSenderOf } from "../identity/workspace-settings";
import { rejectInvalid } from "../invalid-input";
import { invoiceEmailSettingsOfClient } from "../tracking/client";
import type { Email, EmailAttachment, EmailTransport } from "./email-transport";
import { existingInvoice, withDatesThatApply } from "./get-invoice";
import type { Invoice } from "./invoice";
import { validatedToday } from "./invoice-dates";
import { invoiceEmailContent } from "./invoice-email";
import { DraftNotEmailable } from "./invoice-errors";
import { fileNameOf } from "./invoice-file-name";
import { appendSend, loadSends } from "./invoice-sends";
import { loadInvoicePdf, loadInvoiceXml } from "./invoice-store";
import { estimatingRateIn } from "./national-vat";

export class EmailNotConfigured extends Error {
  constructor() {
    super("Email is not set up on this server.");
  }
}

export class InvoiceEmailNotSent extends Error {
  constructor(reason: string) {
    super(`The email could not be sent: ${reason}`);
  }
}

export interface InvoiceEmailInput {
  recipients: string[];
  extraLine?: string | null | undefined;
}

const maxExtraLineLength = 500;

const recipientsMissingProblem = "Add at least one recipient.";

const recipientsProblem = "Enter each recipient as an email address, such as billing@example.com.";

function validated({ recipients, extraLine }: InvoiceEmailInput) {
  const addresses = [...new Set(recipients.map((address) => address.trim()).filter((address) => address !== ""))];
  const line = extraLine?.trim() || null;
  rejectInvalid<"recipients" | "extraLine">({
    recipients:
      addresses.length === 0 ? recipientsMissingProblem : addresses.every(isEmailAddress) ? undefined : recipientsProblem,
    extraLine:
      line === null
        ? undefined
        : /[\r\n]/.test(line)
          ? "Write the extra line as a single line."
          : line.length > maxExtraLineLength
            ? `Keep the extra line to ${maxExtraLineLength} characters.`
            : undefined,
  });
  return { recipients: addresses, extraLine: line };
}

function configured(transport: EmailTransport | null): EmailTransport {
  if (!transport) throw new EmailNotConfigured();
  return transport;
}

function emailable(invoice: Invoice) {
  if (invoice.status === "draft") throw new DraftNotEmailable();
  return invoice;
}

async function composed(transaction: Transaction, workspaceId: string, invoice: Exclude<Invoice, { status: "draft" }>, transport: EmailTransport, extraLine: string | null) {
  const sender = await invoiceEmailSenderOf(transaction, workspaceId);
  const client = await invoiceEmailSettingsOfClient(transaction, workspaceId, invoice.client.id);
  const subject =
    invoice.status === "credit_note"
      ? { kind: "credit_note" as const, number: invoice.number, creditedNumber: invoice.creditedInvoice.number }
      : { kind: "invoice" as const, number: invoice.number, dueDate: invoice.dueDate };
  const content = invoiceEmailContent({
    ...subject,
    language: invoice.language,
    total: invoice.totals.total,
    workspaceName: sender.name,
    extraLine,
  });
  const xml = client.attachEInvoice ? await loadInvoiceXml(transaction, workspaceId, invoice.id) : undefined;
  const attachments: EmailAttachment[] = [
    { filename: fileNameOf(invoice, "pdf"), contentType: "application/pdf", content: await loadInvoicePdf(transaction, workspaceId, invoice.id) },
    ...(xml ? [{ filename: fileNameOf(invoice, "xml"), contentType: "application/xml", content: xml }] : []),
  ];
  return {
    clientRecipients: client.invoiceEmailAddresses,
    email: {
      from: { name: sender.name, address: transport.sendingAddress },
      replyTo: sender.replyTo,
      to: [],
      ...content,
      attachments,
    } satisfies Email,
  };
}

export async function getInvoiceEmail(database: Database, actor: Actor, invoiceId: string, transport: EmailTransport | null) {
  const configuredTransport = configured(transport);
  const { workspaceId } = actor;
  return inWorkspace(database, workspaceId, async (transaction) => {
    const invoice = emailable(await existingInvoice(transaction, workspaceId, invoiceId));
    const { clientRecipients, email } = await composed(transaction, workspaceId, invoice, configuredTransport, null);
    const { from, replyTo, subject, text, attachments } = email;
    return { recipients: clientRecipients, from, replyTo, subject, text, attachments: attachments.map(({ filename }) => filename) };
  });
}

export async function emailInvoice(
  database: Database,
  actor: Actor,
  invoiceId: string,
  input: InvoiceEmailInput,
  transport: EmailTransport | null,
  today = todayInUtc(),
) {
  validatedToday(today);
  const configuredTransport = configured(transport);
  const { recipients, extraLine } = validated(input);
  const { workspaceId } = actor;
  return inWorkspace(database, workspaceId, async (transaction) => {
    const invoice = emailable(await existingInvoice(transaction, workspaceId, invoiceId, { forUpdate: true }));
    const { email } = await composed(transaction, workspaceId, invoice, configuredTransport, extraLine);
    const before = await loadSends(transaction, workspaceId, invoice.id);
    try {
      await configuredTransport.send({ ...email, to: recipients });
    } catch (error) {
      throw new InvoiceEmailNotSent(error instanceof Error ? error.message : String(error));
    }
    const send = await appendSend(transaction, workspaceId, invoice.id, "email", recipients);
    await recordAudit(transaction, actor, {
      action: "invoice.emailed",
      subjectId: invoice.id,
      before: { sends: before.length },
      after: {
        sendId: send.id,
        method: send.method,
        occurredAt: send.occurredAt,
        recipients,
        subject: email.subject,
        extraLine,
        attachments: email.attachments.map(({ filename }) => filename),
      },
    });
    return withDatesThatApply(transaction, workspaceId, invoice, today, estimatingRateIn(transaction));
  });
}
