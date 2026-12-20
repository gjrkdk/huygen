import { inWorkspace, type Database, type Transaction } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { refuseWhileReadOnly } from "../identity/read-only-workspace";
import { todayInUtc } from "../calendar-date";
import { claimedConfirmation, issueConfirmation } from "../confirmation/confirmation";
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
import { DailyEmailLimitReached, DraftNotEmailable, EmailNotConfigured, InvoiceEmailNotSent } from "./invoice-errors";
import { fileNameOf } from "./invoice-file-name";
import { appendSend, countEmailSendsOnDay, loadSends } from "./invoice-sends";
import { loadInvoicePdf, loadInvoiceXml } from "./invoice-store";
import { estimatingRateIn } from "./national-vat";
import { invoiceToSendOf, sendAction, type SendableInvoice } from "./invoice-to-send";
import { refuseUnlessAdmin } from "../identity/admins-only";

export interface InvoiceEmailInput {
  recipients: string[];
  extraLine?: string | null | undefined;
}

export interface InvoiceEmailSendInput {
  recipients?: string[] | undefined;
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

function emailable(invoice: Invoice): SendableInvoice {
  if (invoice.status === "draft") throw new DraftNotEmailable();
  return invoice;
}

async function composed(transaction: Transaction, workspaceId: string, invoice: SendableInvoice, transport: EmailTransport, extraLine: string | null) {
  const sender = await invoiceEmailSenderOf(transaction, workspaceId);
  const client = await invoiceEmailSettingsOfClient(transaction, workspaceId, invoice.client.id);
  const kind =
    invoice.status === "credit_note"
      ? { kind: "credit_note" as const, number: invoice.number, creditedNumber: invoice.creditedInvoice.number }
      : { kind: "invoice" as const, number: invoice.number, dueDate: invoice.dueDate };
  const content = invoiceEmailContent({
    ...kind,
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
      ...content,
      attachments,
    } satisfies Omit<Email, "to">,
  };
}

export async function getInvoiceEmail(database: Database, actor: Actor, invoiceId: string, transport: EmailTransport | null) {
  refuseUnlessAdmin(actor, "invoices");
  const configuredTransport = configured(transport);
  const { workspaceId } = actor;
  return inWorkspace(database, workspaceId, async (transaction) => {
    const invoice = emailable(await existingInvoice(transaction, workspaceId, invoiceId));
    const { clientRecipients, email } = await composed(transaction, workspaceId, invoice, configuredTransport, null);
    const { from, replyTo, subject, text, attachments } = email;
    return { recipients: clientRecipients, from, replyTo, subject, text, attachments: attachments.map(({ filename }) => filename) };
  });
}

async function emailed(
  transaction: Transaction,
  actor: Actor,
  invoice: SendableInvoice,
  { email, recipients, extraLine }: { email: Omit<Email, "to">; recipients: string[]; extraLine: string | null },
  transport: EmailTransport,
  today: string,
) {
  await refuseWhileReadOnly(transaction, actor);
  const limit = transport.dailyLimit;
  if (limit != null && (await countEmailSendsOnDay(transaction, actor.workspaceId, today)) >= limit) throw new DailyEmailLimitReached();
  const before = await loadSends(transaction, actor.workspaceId, invoice.id);
  try {
    await transport.send({ ...email, to: recipients });
  } catch (error) {
    throw new InvoiceEmailNotSent(error instanceof Error ? error.message : String(error));
  }
  const send = await appendSend(transaction, actor.workspaceId, invoice.id, "email", recipients);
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
  return send;
}

export async function emailInvoice(
  database: Database,
  actor: Actor,
  invoiceId: string,
  input: InvoiceEmailInput,
  transport: EmailTransport | null,
  today = todayInUtc(),
) {
  refuseUnlessAdmin(actor, "invoices");
  validatedToday(today);
  const configuredTransport = configured(transport);
  const { recipients, extraLine } = validated(input);
  const { workspaceId } = actor;
  return inWorkspace(database, workspaceId, async (transaction) => {
    const invoice = emailable(await existingInvoice(transaction, workspaceId, invoiceId, { forUpdate: true }));
    const { email } = await composed(transaction, workspaceId, invoice, configuredTransport, extraLine);
    await emailed(transaction, actor, invoice, { email, recipients, extraLine }, configuredTransport, today);
    return withDatesThatApply(transaction, workspaceId, invoice, today, estimatingRateIn(transaction));
  });
}

async function preparedEmail(
  transaction: Transaction,
  workspaceId: string,
  invoiceId: string,
  input: InvoiceEmailSendInput,
  transport: EmailTransport,
) {
  const invoice = emailable(await existingInvoice(transaction, workspaceId, invoiceId, { forUpdate: true }));
  const client = await invoiceEmailSettingsOfClient(transaction, workspaceId, invoice.client.id);
  const { recipients, extraLine } = validated({ recipients: input.recipients ?? client.invoiceEmailAddresses, extraLine: input.extraLine });
  const { email } = await composed(transaction, workspaceId, invoice, transport, extraLine);
  const { from, replyTo, subject, text, attachments } = email;
  const preview = {
    via: "email" as const,
    invoice: invoiceToSendOf(invoice),
    email: { recipients, from, replyTo, subject, text, attachments: attachments.map(({ filename }) => filename) },
  };
  return { invoice, email, recipients, extraLine, preview };
}

export async function previewInvoiceEmailSend(
  database: Database,
  actor: Actor,
  invoiceId: string,
  input: InvoiceEmailSendInput,
  transport: EmailTransport | null,
) {
  refuseUnlessAdmin(actor, "invoices");
  const configuredTransport = configured(transport);
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const { preview } = await preparedEmail(transaction, actor.workspaceId, invoiceId, input, configuredTransport);
    const confirmation = await issueConfirmation(transaction, actor, { action: sendAction, subjectId: preview.invoice.id, preview });
    return { ...preview, confirmation };
  });
}

export async function emailConfirmedInvoice(
  database: Database,
  actor: Actor,
  invoiceId: string,
  input: InvoiceEmailSendInput,
  code: string,
  transport: EmailTransport | null,
  today = todayInUtc(),
) {
  refuseUnlessAdmin(actor, "invoices");
  const configuredTransport = configured(transport);
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const prepared = await preparedEmail(transaction, actor.workspaceId, invoiceId, input, configuredTransport);
    const confirmation = await claimedConfirmation(transaction, actor, { action: sendAction, subjectId: prepared.invoice.id, code });
    confirmation.rejectIfChanged(prepared.preview);
    const send = await emailed(transaction, actor, prepared.invoice, prepared, configuredTransport, today);
    return { ...prepared.preview, send };
  });
}
