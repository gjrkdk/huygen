import { inWorkspace, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { peppolIdentifierOfClient } from "../tracking/client";
import { existingInvoice } from "./get-invoice";
import type { PeppolIdentifier } from "./peppol-identifier";
import type { PeppolTransport } from "./peppol-transport";
import { refuseUnlessAdmin } from "../identity/admins-only";

export type PeppolRecipientStatus = "can_receive" | "not_on_peppol" | "no_identifier" | "unavailable";

export interface PeppolRecipient {
  status: PeppolRecipientStatus;
  identifier: PeppolIdentifier | null;
}

export async function lookUpPeppolRecipient(
  database: Database,
  actor: Actor,
  invoiceId: string,
  transport: PeppolTransport,
): Promise<PeppolRecipient> {
  refuseUnlessAdmin(actor, "invoices");
  const identifier = await inWorkspace(database, actor.workspaceId, async (transaction) => {
    const invoice = await existingInvoice(transaction, actor.workspaceId, invoiceId);
    return peppolIdentifierOfClient(transaction, actor.workspaceId, invoice.client.id);
  });
  if (identifier === null) return { status: "no_identifier", identifier };
  try {
    const { canReceive } = await transport.lookUpParticipant(identifier);
    return { status: canReceive ? "can_receive" : "not_on_peppol", identifier };
  } catch {
    return { status: "unavailable", identifier };
  }
}
