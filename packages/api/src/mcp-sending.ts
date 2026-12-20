import {
  confirmationMinutesValid,
  emailConfirmedInvoice,
  previewInvoiceEmailSend,
  previewPeppolSend,
  sendConfirmedViaPeppol,
  type Actor,
  type ConfirmationCode,
  type Database,
  type EmailTransport,
  type InvoiceToSend,
  type PeppolReachability,
  type PeppolSending,
  type PeppolTransport,
} from "@huygen/domain";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { formatMoney } from "./format";
import { confirmationCode, confirming, IssuedConfirmation } from "./mcp-confirming";
import { toolResult } from "./mcp-result";
import { Money, PeppolIdentifier, PeppolSendStatus } from "./schemas";

export interface SendingTransports {
  email: EmailTransport | null;
  peppol: PeppolTransport | null;
}

interface Sending {
  transports: SendingTransports;
  billing: boolean;
}

const InvoiceToSendSchema = z.object({
  id: z.string(),
  kind: z.enum(["invoice", "credit_note"]),
  number: z.string(),
  client: z.object({ id: z.string(), name: z.string() }),
  total: Money.describe("The total including tax"),
});

const EmailToSend = z.object({
  recipients: z.array(z.string()).describe("The email addresses the email goes to"),
  from: z.object({ name: z.string().nullable(), address: z.string() }).describe("The sender: the workspace's name at this server's sending address"),
  replyTo: z.string().nullable().describe("The workspace's invoice email address, which replies go to"),
  subject: z.string(),
  text: z.string().describe("The text in the invoice language, with the extra line as its own paragraph"),
  attachments: z.array(z.string()).describe("The stored PDF, and the stored e-invoice when the client has it turned on"),
});

const PeppolToSend = z.object({
  recipient: PeppolIdentifier.describe("The client's Peppol identifier the invoice is addressed to"),
  reachable: z
    .enum(["can_receive", "not_on_peppol", "unavailable"])
    .describe("Whether the client can receive on Peppol: unavailable when the lookup could not be done; not_on_peppol means sending records that nothing was sent"),
});

const PeppolSendingSchema = z.object({
  status: PeppolSendStatus.nullable(),
  canSend: z.boolean().describe("Whether the invoice can be sent over Peppol again: after a failure or when the client was not on Peppol"),
  reason: z.string().nullable().describe("Why nothing was sent or why sending failed; null otherwise"),
});

const SentInvoice = z.object({
  sent: z.boolean().describe("Whether the invoice is sent; false for a preview"),
  via: z.enum(["email", "peppol"]),
  invoice: InvoiceToSendSchema,
  email: EmailToSend.optional().describe("The email; only when sending by email"),
  peppol: PeppolToSend.optional().describe("Where the invoice goes; only when sending over Peppol"),
  send: z
    .object({ id: z.string(), method: z.literal("email"), occurredAt: z.string(), recipients: z.array(z.string()) })
    .optional()
    .describe("The send the email added to the invoice; only after sending by email"),
  sending: PeppolSendingSchema.optional().describe("The Peppol status after this attempt; only after sending over Peppol"),
  confirmation: IssuedConfirmation.optional().describe("The code to confirm the send with; only in a preview"),
});

type Email = z.infer<typeof EmailToSend>;

function documentText({ kind, number, client, total }: InvoiceToSend) {
  return `${kind === "credit_note" ? "credit note" : "invoice"} ${number} for ${client.name}, total ${formatMoney(total)}`;
}

function senderText({ from }: Email) {
  return from.name ? `${from.name} <${from.address}>` : from.address;
}

function emailText(email: Email) {
  const replies = email.replyTo ? ` with replies to ${email.replyTo}` : "";
  return `to ${email.recipients.join(", ")}, from ${senderText(email)}${replies}, subject "${email.subject}", with ${email.attachments.join(" and ")} attached`;
}

type Peppol = z.infer<typeof PeppolToSend>;

const reachabilityTexts: Record<PeppolReachability, string> = {
  can_receive: "which can receive on Peppol",
  not_on_peppol:
    "which cannot receive on Peppol: confirming records that nothing was sent, and the user should send the PDF to the client another way",
  unavailable: "whose Peppol status could not be looked up now: confirming looks it up again and sends nothing if Peppol still cannot be reached",
};

function peppolText({ recipient, reachable }: Peppol) {
  return `over Peppol to ${recipient.scheme}:${recipient.value}, ${reachabilityTexts[reachable]}`;
}

function confirmText(how: string, { code }: ConfirmationCode) {
  return `Nothing has been sent yet. To send it, show the user this and call send_invoice again with ${how} and the confirmation code ${code} within ${confirmationMinutesValid} minutes.`;
}

function sendingOf({ status, canSend, history }: PeppolSending) {
  return { status, canSend, reason: history.at(-1)?.reason ?? null };
}

function peppolSentText(invoice: InvoiceToSend, peppol: Peppol, { status, reason }: z.infer<typeof PeppolSendingSchema>) {
  const document = documentText(invoice);
  const to = `${peppol.recipient.scheme}:${peppol.recipient.value}`;
  if (status === "sending") return `Handed ${document}, to the Peppol provider for ${to}; it is on its way. get_invoice shows when it is delivered.`;
  return `Did not send ${document} over Peppol to ${to}. ${reason}`;
}

interface SendInput {
  invoiceId: string;
  via: "email" | "peppol";
  recipients?: string[] | undefined;
  extraLine?: string | undefined;
}

function previewSend(database: Database, actor: Actor, { transports, billing }: Sending, { invoiceId, via, recipients, extraLine }: SendInput) {
  if (via === "peppol") {
    return toolResult(
      async () => ({ sent: false, ...(await previewPeppolSend(database, actor, invoiceId, transports.peppol, { billing })) }),
      ({ invoice, peppol, confirmation }) =>
        `Sending cannot be undone. This would send ${documentText(invoice)}, ${peppolText(peppol)}. ${confirmText("via peppol", confirmation)}`,
    );
  }
  return toolResult(
    async () => ({ sent: false, ...(await previewInvoiceEmailSend(database, actor, invoiceId, { recipients, extraLine }, transports.email)) }),
    ({ invoice, email, confirmation }) =>
      `Sending cannot be undone. This would email ${documentText(invoice)}, ${emailText(email)}. ${confirmText("the same via, recipients and extra line", confirmation)}`,
  );
}

function confirmedSend(database: Database, actor: Actor, { transports, billing }: Sending, { invoiceId, via, recipients, extraLine }: SendInput, code: string) {
  if (via === "peppol") {
    return toolResult(
      async () => {
        const { sending, ...sent } = await sendConfirmedViaPeppol(database, actor, invoiceId, code, transports.peppol, { billing });
        return { sent: sending.status === "sending", ...sent, sending: sendingOf(sending) };
      },
      ({ invoice, peppol, sending }) => peppolSentText(invoice, peppol, sending),
    );
  }
  return toolResult(
    async () => {
      const { send, ...emailed } = await emailConfirmedInvoice(database, actor, invoiceId, { recipients, extraLine }, code, transports.email);
      return { sent: true, ...emailed, send: { ...send, method: "email" as const, occurredAt: send.occurredAt.toISOString() } };
    },
    ({ invoice, email }) => `Emailed ${documentText(invoice)}, to ${email.recipients.join(", ")}.`,
  );
}

export function registerSendingTool(server: McpServer, database: Database, actor: Actor, sending: Sending) {
  server.registerTool(
    "send_invoice",
    {
      title: "Send an invoice",
      description: `Sends a finalised invoice or credit note to the client by email or over Peppol, in two steps because a send cannot be undone. Called without a confirmation code it sends nothing and returns a preview with a code. Called again with that code within ${confirmationMinutesValid} minutes and the same via, recipients and extra line, it sends. A code works once, for this one invoice, and is refused when the recipients, the extra line, the total or anything else the preview showed changed.`,
      inputSchema: z.object({
        invoiceId: z.string().describe("The finalised invoice or credit note, as list_invoices gives it"),
        via: z.enum(["email", "peppol"]).describe("email, or peppol for the client's Peppol identifier"),
        recipients: z
          .array(z.string())
          .optional()
          .describe("Only for email: the addresses to send to this once; leave it out for the client's invoice email addresses"),
        extraLine: z.string().optional().describe("Only for email: one line of your own, added as its own paragraph before the closing"),
        confirmationCode,
      }),
      outputSchema: SentInvoice,
      annotations: confirming,
    },
    ({ confirmationCode, ...input }) =>
      confirmationCode === undefined
        ? previewSend(database, actor, sending, input)
        : confirmedSend(database, actor, sending, input, confirmationCode),
  );
}
