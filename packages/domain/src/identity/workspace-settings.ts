import { eq, inWorkspace, workspaces, type Database } from "@huygen/db";
import { vatRateFromBasisPoints, vatRateToBasisPoints } from "../billing/vat-rate";
import { Forbidden, type Actor } from "./identity";
import { roleAllows } from "./roles";

export interface WorkspaceSettings {
  companyName: string | null;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  country: string | null;
  vatNumber: string | null;
  defaultVatRate: string;
}

export interface WorkspaceSettingsInput {
  companyName: string;
  street?: string | null | undefined;
  postalCode?: string | null | undefined;
  city?: string | null | undefined;
  country: string;
  vatNumber?: string | null | undefined;
  defaultVatRate: string;
}

const columns = {
  companyName: workspaces.companyName,
  street: workspaces.street,
  postalCode: workspaces.postalCode,
  city: workspaces.city,
  country: workspaces.country,
  vatNumber: workspaces.vatNumber,
  defaultVatRateBasisPoints: workspaces.defaultVatRateBasisPoints,
};

type Row = Pick<typeof workspaces.$inferSelect, keyof typeof columns>;

function settingsOf({ defaultVatRateBasisPoints, ...details }: Row): WorkspaceSettings {
  return { ...details, defaultVatRate: vatRateFromBasisPoints(defaultVatRateBasisPoints) };
}

function presentOrNull(value: string | null | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export async function getWorkspaceSettings(database: Database, actor: Actor) {
  const [row] = await inWorkspace(database, actor.workspaceId, (transaction) =>
    transaction.select(columns).from(workspaces).where(eq(workspaces.id, actor.workspaceId)),
  );
  return settingsOf(row!);
}

export async function updateWorkspaceSettings(database: Database, actor: Actor, input: WorkspaceSettingsInput) {
  if (!roleAllows(actor.role, "admin")) throw new Forbidden();
  const [row] = await inWorkspace(database, actor.workspaceId, (transaction) =>
    transaction
      .update(workspaces)
      .set({
        companyName: input.companyName.trim(),
        street: presentOrNull(input.street),
        postalCode: presentOrNull(input.postalCode),
        city: presentOrNull(input.city),
        country: input.country,
        vatNumber: presentOrNull(input.vatNumber),
        defaultVatRateBasisPoints: vatRateToBasisPoints(input.defaultVatRate),
      })
      .where(eq(workspaces.id, actor.workspaceId))
      .returning(columns),
  );
  return settingsOf(row!);
}
