import { and, asPeppolCompany, eq, inWorkspace, workspaces, type Database, type Transaction } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "./identity";
import { rejectInvalid } from "../invalid-input";
import { peppolIdentifiersOf } from "../billing/peppol-identifier";
import type { PeppolSender, PeppolTransport, PeppolVerification } from "../billing/peppol-transport";
import { refuseUnlessAdmin } from "./admins-only";

export type PeppolConnectionStatus = "not_connected" | PeppolVerification["status"];

export interface PeppolConnection {
  status: PeppolConnectionStatus;
  verificationUrl: string | null;
}

export const peppolProviderActorId = "peppol-provider";

export class PeppolNotConfigured extends Error {
  constructor() {
    super("Peppol is not set up on this server.");
  }
}

export class PeppolUnavailable extends Error {
  constructor() {
    super("Peppol could not be reached. Try again later.");
  }
}

const columns = {
  companyName: workspaces.companyName,
  street: workspaces.street,
  postalCode: workspaces.postalCode,
  city: workspaces.city,
  country: workspaces.country,
  vatNumber: workspaces.vatNumber,
  companyRegistrationNumber: workspaces.companyRegistrationNumber,
  fixedPeppolScheme: workspaces.fixedPeppolScheme,
  fixedPeppolValue: workspaces.fixedPeppolValue,
  peppolCompanyId: workspaces.peppolCompanyId,
  peppolVerificationStatus: workspaces.peppolVerificationStatus,
  peppolVerificationUrl: workspaces.peppolVerificationUrl,
};

type Row = Pick<typeof workspaces.$inferSelect, keyof typeof columns>;

function connectionOf(row: Row): PeppolConnection {
  return {
    status: row.peppolVerificationStatus ?? "not_connected",
    verificationUrl: row.peppolVerificationStatus === "pending" ? row.peppolVerificationUrl : null,
  };
}

function senderOf(row: Row): PeppolSender {
  const { peppolIdentifier } = peppolIdentifiersOf(row, row);
  const { companyName, street, postalCode, city, country } = row;
  rejectInvalid({
    companyName: companyName ? undefined : "Fill in the company name before connecting to Peppol.",
    street: street ? undefined : "Fill in the street before connecting to Peppol.",
    postalCode: postalCode ? undefined : "Fill in the postal code before connecting to Peppol.",
    city: city ? undefined : "Fill in the city before connecting to Peppol.",
    country: country ? undefined : "Choose the country before connecting to Peppol.",
    peppolIdentifier: peppolIdentifier ? undefined : "Fill in the Peppol identifier before connecting to Peppol.",
  });
  return {
    name: companyName!,
    street: street!,
    postalCode: postalCode!,
    city: city!,
    country: country!,
    vatNumber: row.vatNumber,
    companyRegistrationNumber: row.companyRegistrationNumber,
    peppolIdentifier: peppolIdentifier!,
  };
}

async function workspaceRow(transaction: Transaction, workspaceId: string, { forUpdate = false } = {}) {
  const query = transaction.select(columns).from(workspaces).where(eq(workspaces.id, workspaceId));
  const [row] = forUpdate ? await query.for("update") : await query;
  return row!;
}

export async function unlessUnavailable<T>(call: () => Promise<T>) {
  try {
    return await call();
  } catch {
    throw new PeppolUnavailable();
  }
}

export async function connectToPeppol(database: Database, actor: Actor, transport: PeppolTransport) {
  refuseUnlessAdmin(actor, "settings");
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const before = await workspaceRow(transaction, actor.workspaceId, { forUpdate: true });
    if (before.peppolCompanyId !== null) return connectionOf(before);
    const sender = senderOf(before);
    const registered = await unlessUnavailable(() => transport.registerSender(sender));
    const [after] = await transaction
      .update(workspaces)
      .set({
        peppolCompanyId: registered.companyId,
        peppolVerificationStatus: registered.status,
        peppolVerificationUrl: registered.verificationUrl,
      })
      .where(eq(workspaces.id, actor.workspaceId))
      .returning(columns);
    const connection = connectionOf(after!);
    await recordAudit(transaction, actor, {
      action: "workspace.peppol_connected",
      subjectId: actor.workspaceId,
      before: connectionOf(before),
      after: { ...connection, companyId: registered.companyId, sender },
    });
    return connection;
  });
}

async function storeVerification(
  database: Database,
  actor: Pick<Actor, "userId" | "workspaceId">,
  companyId: string,
  verification: PeppolVerification,
) {
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const before = await workspaceRow(transaction, actor.workspaceId, { forUpdate: true });
    if (before.peppolCompanyId !== companyId) return connectionOf(before);
    const unchanged =
      verification.status === before.peppolVerificationStatus && verification.verificationUrl === before.peppolVerificationUrl;
    if (unchanged) return connectionOf(before);
    const [after] = await transaction
      .update(workspaces)
      .set({ peppolVerificationStatus: verification.status, peppolVerificationUrl: verification.verificationUrl })
      .where(and(eq(workspaces.id, actor.workspaceId), eq(workspaces.peppolCompanyId, companyId)))
      .returning(columns);
    const connection = connectionOf(after!);
    if (before.peppolVerificationStatus !== verification.status) {
      await recordAudit(transaction, actor, {
        action: "workspace.peppol_verification_changed",
        subjectId: actor.workspaceId,
        before: connectionOf(before),
        after: connection,
      });
    }
    return connection;
  });
}

export async function getPeppolConnection(database: Database, actor: Actor, transport: PeppolTransport | null) {
  refuseUnlessAdmin(actor, "settings");
  const stored = await inWorkspace(database, actor.workspaceId, (transaction) => workspaceRow(transaction, actor.workspaceId));
  if (transport === null || stored.peppolCompanyId === null) return connectionOf(stored);
  const companyId = stored.peppolCompanyId;
  let verification: PeppolVerification;
  try {
    verification = await transport.readVerification(companyId);
  } catch {
    return connectionOf(stored);
  }
  return storeVerification(database, actor, companyId, verification);
}

export async function workspaceIdOfPeppolCompany(database: Database, companyId: string) {
  const [workspace] = await asPeppolCompany(database, companyId, (transaction) =>
    transaction.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.peppolCompanyId, companyId)),
  );
  return workspace?.id ?? null;
}

export async function refreshPeppolVerification(database: Database, companyId: string, transport: PeppolTransport) {
  const workspaceId = await workspaceIdOfPeppolCompany(database, companyId);
  if (workspaceId === null) return { known: false };
  const verification = await unlessUnavailable(() => transport.readVerification(companyId));
  await storeVerification(database, { userId: peppolProviderActorId, workspaceId }, companyId, verification);
  return { known: true };
}

export async function verifiedPeppolCompanyId(transaction: Transaction, workspaceId: string) {
  const { peppolCompanyId, peppolVerificationStatus } = await workspaceRow(transaction, workspaceId);
  return peppolVerificationStatus === "verified" ? peppolCompanyId : null;
}
