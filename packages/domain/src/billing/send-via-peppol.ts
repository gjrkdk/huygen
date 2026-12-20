import { randomUUID } from "node:crypto";
import { inWorkspace, type Database, type Transaction } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { claimedConfirmation, issueConfirmation } from "../confirmation/confirmation";
import { PeppolNotConfigured, unlessUnavailable, verifiedPeppolCompanyId } from "../identity/peppol-connection";
import { peppolIdentifierOfClient } from "../tracking/client";
import { existingInvoice } from "./get-invoice";
import { ClientPeppolIdentifierMissing, CreditedInvoiceNotForPeppol, EInvoiceNotForPeppol, InvoiceAlreadySentOverPeppol, InvoiceXmlNotFound, PeppolNotVerified } from "./invoice-errors";
import { loadEInvoice, loadInvoiceXml } from "./invoice-store";
import { appendPeppolSendEvent, loadPeppolSendLog, sendingOf, type PeppolSendEvent } from "./peppol-send-log";
import type { PeppolIdentifier } from "./peppol-identifier";
import type { PeppolRecipientStatus } from "./peppol-recipient";
import type { PeppolDocument, PeppolTransport } from "./peppol-transport";
import { invoiceToSendOf, sendAction } from "./invoice-to-send";
import { refuseUnlessAdmin } from "../identity/admins-only";
import { noPlanLimits, refuseOnTheFreePlan } from "../identity/free-plan-limits";
import type { PlanQuery } from "../identity/workspace-plan";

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

async function sendable(transaction: Transaction, actor: Actor, invoiceId: string, plan: PlanQuery) {
  const { workspaceId } = actor;
  await refuseOnTheFreePlan(transaction, actor, "peppol", plan);
  const invoice = await existingInvoice(transaction, workspaceId, invoiceId, { forUpdate: true });
  if (invoice.status === "credited") throw new CreditedInvoiceNotForPeppol();
  const eInvoice = invoice.status === "draft" ? null : await loadEInvoice(transaction, workspaceId, invoice.id);
  if (invoice.status === "draft" || !eInvoice) throw new InvoiceXmlNotFound();
  if (eInvoice.format !== "peppol-bis-3") throw new EInvoiceNotForPeppol();
  const xml = (await loadInvoiceXml(transaction, workspaceId, invoice.id))!;
  const companyId = await verifiedPeppolCompanyId(transaction, workspaceId);
  if (companyId === null) throw new PeppolNotVerified();
  const recipient = await peppolIdentifierOfClient(transaction, workspaceId, invoice.client.id);
  if (recipient === null) throw new ClientPeppolIdentifierMissing();
  const history = await loadPeppolSendLog(transaction, workspaceId, invoice.id);
  const before = sendingOf(history);
  if (!before.canSend) throw new InvoiceAlreadySentOverPeppol();
  return { invoice, xml, companyId, recipient, history, before };
}

type Sendable = Awaited<ReturnType<typeof sendable>>;

async function attempted(transaction: Transaction, actor: Actor, { invoice, xml, companyId, recipient, history, before }: Sendable, transport: PeppolTransport) {
  const { canReceive } = await unlessUnavailable(() => transport.lookUpParticipant(recipient));
  const outcome: Outcome = canReceive
    ? await handOver(transport, { companyId, recipient, xml })
    : { status: "not_on_peppol", documentId: null, reason: notOnPeppolReason };
  const event = await appendPeppolSendEvent(transaction, actor.workspaceId, invoice.id, { attemptId: randomUUID(), recipient, ...outcome });
  await recordAudit(transaction, actor, {
    action: "invoice.peppol_send_attempted",
    subjectId: invoice.id,
    before: { status: before.status },
    after: event,
  });
  return sendingOf([...history, event]);
}

export function sendViaPeppol(database: Database, actor: Actor, invoiceId: string, transport: PeppolTransport, plan: PlanQuery = noPlanLimits) {
  refuseUnlessAdmin(actor, "invoices");
  return inWorkspace(database, actor.workspaceId, async (transaction) =>
    attempted(transaction, actor, await sendable(transaction, actor, invoiceId, plan), transport),
  );
}

function configured(transport: PeppolTransport | null) {
  if (transport === null) throw new PeppolNotConfigured();
  return transport;
}

function previewOf({ invoice, recipient }: Sendable) {
  return { via: "peppol" as const, invoice: invoiceToSendOf(invoice), recipient };
}

export type PeppolReachability = Exclude<PeppolRecipientStatus, "no_identifier">;

async function reachabilityOf(transport: PeppolTransport, recipient: PeppolIdentifier): Promise<PeppolReachability> {
  try {
    const { canReceive } = await transport.lookUpParticipant(recipient);
    return canReceive ? "can_receive" : "not_on_peppol";
  } catch {
    return "unavailable";
  }
}

export async function previewPeppolSend(database: Database, actor: Actor, invoiceId: string, transport: PeppolTransport | null, plan: PlanQuery = noPlanLimits) {
  refuseUnlessAdmin(actor, "invoices");
  const configuredTransport = configured(transport);
  const { preview, confirmation } = await inWorkspace(database, actor.workspaceId, async (transaction) => {
    const toSend = previewOf(await sendable(transaction, actor, invoiceId, plan));
    return { preview: toSend, confirmation: await issueConfirmation(transaction, actor, { action: sendAction, subjectId: toSend.invoice.id, preview: toSend }) };
  });
  const reachable = await reachabilityOf(configuredTransport, preview.recipient);
  return { via: preview.via, invoice: preview.invoice, peppol: { recipient: preview.recipient, reachable }, confirmation };
}

export function sendConfirmedViaPeppol(
  database: Database,
  actor: Actor,
  invoiceId: string,
  code: string,
  transport: PeppolTransport | null,
  plan: PlanQuery = noPlanLimits,
) {
  refuseUnlessAdmin(actor, "invoices");
  const configuredTransport = configured(transport);
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const toSend = await sendable(transaction, actor, invoiceId, plan);
    const confirmation = await claimedConfirmation(transaction, actor, { action: sendAction, subjectId: toSend.invoice.id, code });
    const preview = previewOf(toSend);
    confirmation.rejectIfChanged(preview);
    const sending = await attempted(transaction, actor, toSend, configuredTransport);
    const reachable: PeppolReachability = sending.status === "not_on_peppol" ? "not_on_peppol" : "can_receive";
    return { via: preview.via, invoice: preview.invoice, peppol: { recipient: toSend.recipient, reachable }, sending };
  });
}
