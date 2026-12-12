import { and, asc, desc, eq, peppolSends, type Transaction } from "@huygen/db";
import type { PeppolIdentifier } from "./peppol-identifier";

export type PeppolSendStatus = (typeof peppolSends.$inferSelect)["status"];

export interface PeppolSendEvent {
  attemptId: string;
  occurredAt: Date;
  status: PeppolSendStatus;
  recipient: PeppolIdentifier;
  documentId: string | null;
  reason: string | null;
}

export interface PeppolSending {
  status: PeppolSendStatus | null;
  canSend: boolean;
  history: PeppolSendEvent[];
}

const resendableAfter = new Set<PeppolSendStatus | null>([null, "not_on_peppol", "failed"]);

export function canSendAfter(status: PeppolSendStatus | null) {
  return resendableAfter.has(status);
}

export function sendingOf(history: PeppolSendEvent[]): PeppolSending {
  const status = history.at(-1)?.status ?? null;
  return { status, canSend: canSendAfter(status), history };
}

function eventOf(row: typeof peppolSends.$inferSelect): PeppolSendEvent {
  return {
    attemptId: row.attemptId,
    occurredAt: row.occurredAt,
    status: row.status,
    recipient: { scheme: row.recipientScheme, value: row.recipientValue },
    documentId: row.documentId,
    reason: row.reason,
  };
}

export async function loadPeppolSendLog(transaction: Transaction, workspaceId: string, invoiceId: string) {
  const rows = await transaction
    .select()
    .from(peppolSends)
    .where(and(eq(peppolSends.workspaceId, workspaceId), eq(peppolSends.invoiceId, invoiceId)))
    .orderBy(asc(peppolSends.occurredAt), asc(peppolSends.id));
  return rows.map(eventOf);
}

export async function appendPeppolSendEvent(
  transaction: Transaction,
  workspaceId: string,
  invoiceId: string,
  event: Omit<PeppolSendEvent, "occurredAt">,
) {
  const [row] = await transaction
    .insert(peppolSends)
    .values({
      workspaceId,
      invoiceId,
      attemptId: event.attemptId,
      status: event.status,
      recipientScheme: event.recipient.scheme,
      recipientValue: event.recipient.value,
      documentId: event.documentId,
      reason: event.reason,
    })
    .returning();
  return eventOf(row!);
}

export async function lastPeppolStatuses(transaction: Transaction, workspaceId: string) {
  const rows = await transaction
    .selectDistinctOn([peppolSends.invoiceId], { invoiceId: peppolSends.invoiceId, status: peppolSends.status })
    .from(peppolSends)
    .where(eq(peppolSends.workspaceId, workspaceId))
    .orderBy(peppolSends.invoiceId, desc(peppolSends.occurredAt), desc(peppolSends.id));
  return new Map(rows.map(({ invoiceId, status }) => [invoiceId, status]));
}

export async function invoiceIdOfPeppolDocument(transaction: Transaction, workspaceId: string, documentId: string) {
  const [row] = await transaction
    .select({ invoiceId: peppolSends.invoiceId })
    .from(peppolSends)
    .where(and(eq(peppolSends.workspaceId, workspaceId), eq(peppolSends.documentId, documentId)))
    .limit(1);
  return row?.invoiceId ?? null;
}
