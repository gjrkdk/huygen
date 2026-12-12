import { randomUUID } from "node:crypto";
import { inWorkspace, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { unlessUnavailable, verifiedPeppolCompanyId } from "../identity/peppol-connection";
import { peppolIdentifierOfClient } from "../tracking/client";
import { existingInvoice } from "./get-invoice";
import { ClientPeppolIdentifierMissing, CreditedInvoiceNotForPeppol, EInvoiceNotForPeppol, InvoiceAlreadySentOverPeppol, InvoiceXmlNotFound, PeppolNotVerified } from "./invoice-errors";
import { loadEInvoice, loadInvoiceXml } from "./invoice-store";
import { appendPeppolSendEvent, loadPeppolSendLog, sendingOf, type PeppolSendEvent } from "./peppol-send-log";
import type { PeppolDocument, PeppolTransport } from "./peppol-transport";

type Outcome = Pick<PeppolSendEvent, "status" | "documentId" | "reason">;

export const notOnPeppolReason = "The client cannot receive invoices over Peppol. Send the PDF to the client yourself.";

async function handOver(transport: PeppolTransport, document: PeppolDocument): Promise<Outcome> {
  try {
    const { documentId } = await transport.sendDocument(document);
    return { status: "sending", documentId, reason: null };
  } catch (error) {
    const reason = `The Peppol provider did not take the invoice: ${error instanceof Error ? error.message : String(error)}`;
    return { status: "failed", documentId: null, reason };
  }
}

export function sendViaPeppol(database: Database, actor: Actor, invoiceId: string, transport: PeppolTransport) {
  const { workspaceId } = actor;
  return inWorkspace(database, workspaceId, async (transaction) => {
    const invoice = await existingInvoice(transaction, workspaceId, invoiceId, { forUpdate: true });
    if (invoice.status === "credited") throw new CreditedInvoiceNotForPeppol();
    const eInvoice = invoice.status === "draft" ? null : await loadEInvoice(transaction, workspaceId, invoice.id);
    if (!eInvoice) throw new InvoiceXmlNotFound();
    if (eInvoice.format !== "peppol-bis-3") throw new EInvoiceNotForPeppol();
    const xml = (await loadInvoiceXml(transaction, workspaceId, invoice.id))!;
    const companyId = await verifiedPeppolCompanyId(transaction, workspaceId);
    if (companyId === null) throw new PeppolNotVerified();
    const recipient = await peppolIdentifierOfClient(transaction, workspaceId, invoice.client.id);
    if (recipient === null) throw new ClientPeppolIdentifierMissing();
    const history = await loadPeppolSendLog(transaction, workspaceId, invoice.id);
    const before = sendingOf(history);
    if (!before.canSend) throw new InvoiceAlreadySentOverPeppol();
    const { canReceive } = await unlessUnavailable(() => transport.lookUpParticipant(recipient));
    const outcome: Outcome = canReceive
      ? await handOver(transport, { companyId, recipient, xml })
      : { status: "not_on_peppol", documentId: null, reason: notOnPeppolReason };
    const event = await appendPeppolSendEvent(transaction, workspaceId, invoice.id, { attemptId: randomUUID(), recipient, ...outcome });
    await recordAudit(transaction, actor, {
      action: "invoice.peppol_send_attempted",
      subjectId: invoice.id,
      before: { status: before.status },
      after: event,
    });
    return sendingOf([...history, event]);
  });
}
