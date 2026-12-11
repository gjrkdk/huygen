import { and, eq, inWorkspace, peppolSends, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { peppolProviderActorId, unlessUnavailable, workspaceIdOfPeppolCompany } from "../identity/peppol-connection";
import { existingInvoice } from "./get-invoice";
import { appendPeppolSendEvent, loadPeppolSendLog, sendingOf, type PeppolSendEvent } from "./peppol-send-log";
import type { PeppolDocumentStatus, PeppolTransport } from "./peppol-transport";

type Settled = Exclude<PeppolDocumentStatus, { status: "sending" }>;

async function storeDelivery(
  database: Database,
  actor: Pick<Actor, "userId" | "workspaceId">,
  invoiceId: string,
  sent: PeppolSendEvent,
  settled: Settled,
) {
  const { workspaceId } = actor;
  return inWorkspace(database, workspaceId, async (transaction) => {
    await existingInvoice(transaction, workspaceId, invoiceId, { forUpdate: true });
    const history = await loadPeppolSendLog(transaction, workspaceId, invoiceId);
    const last = history.at(-1);
    if (last?.attemptId !== sent.attemptId || last.status !== "sending") return sendingOf(history);
    const event = await appendPeppolSendEvent(transaction, workspaceId, invoiceId, {
      attemptId: last.attemptId,
      recipient: last.recipient,
      documentId: last.documentId,
      status: settled.status,
      reason: settled.status === "failed" ? settled.reason : null,
    });
    await recordAudit(transaction, actor, {
      action: "invoice.peppol_delivery_changed",
      subjectId: invoiceId,
      before: { status: last.status },
      after: event,
    });
    return sendingOf([...history, event]);
  });
}

function settledOf(status: PeppolDocumentStatus): Settled | null {
  return status.status === "sending" ? null : status;
}

export async function getPeppolSending(database: Database, actor: Actor, invoiceId: string, transport: PeppolTransport | null) {
  const { workspaceId } = actor;
  const history = await inWorkspace(database, workspaceId, async (transaction) => {
    const invoice = await existingInvoice(transaction, workspaceId, invoiceId);
    return loadPeppolSendLog(transaction, workspaceId, invoice.id);
  });
  const last = history.at(-1);
  if (transport === null || last?.status !== "sending" || last.documentId === null) return sendingOf(history);
  let settled: Settled | null;
  try {
    settled = settledOf(await transport.readDocumentStatus(last.documentId));
  } catch {
    return sendingOf(history);
  }
  return settled ? storeDelivery(database, actor, invoiceId, last, settled) : sendingOf(history);
}

export async function refreshPeppolDelivery(database: Database, companyId: string, documentId: string, transport: PeppolTransport) {
  const workspaceId = await workspaceIdOfPeppolCompany(database, companyId);
  if (workspaceId === null) return { known: false };
  const sent = await inWorkspace(database, workspaceId, async (transaction) => {
    const [row] = await transaction
      .select({ invoiceId: peppolSends.invoiceId, attemptId: peppolSends.attemptId })
      .from(peppolSends)
      .where(and(eq(peppolSends.workspaceId, workspaceId), eq(peppolSends.documentId, documentId)))
      .limit(1);
    if (!row) return null;
    const last = (await loadPeppolSendLog(transaction, workspaceId, row.invoiceId)).at(-1)!;
    return { invoiceId: row.invoiceId, last };
  });
  if (sent === null) return { known: false };
  if (sent.last.status !== "sending" || sent.last.documentId !== documentId) return { known: true };
  const settled = settledOf(await unlessUnavailable(() => transport.readDocumentStatus(documentId)));
  if (settled) await storeDelivery(database, { userId: peppolProviderActorId, workspaceId }, sent.invoiceId, sent.last, settled);
  return { known: true };
}
