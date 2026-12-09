import { eq, inWorkspace, workspaces, type Database, type Transaction } from "@huygen/db";
import { vatRateFromBasisPoints, vatRateToBasisPoints } from "../billing/vat-rate";
import { InvalidInput } from "../invalid-input";
import { countryCodes } from "./country-codes";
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

const knownCountryCodes = new Set(countryCodes);

const sellerColumns = {
  companyName: workspaces.companyName,
  street: workspaces.street,
  postalCode: workspaces.postalCode,
  city: workspaces.city,
  country: workspaces.country,
  vatNumber: workspaces.vatNumber,
};

const columns = { ...sellerColumns, defaultVatRateBasisPoints: workspaces.defaultVatRateBasisPoints };

type Row = Pick<typeof workspaces.$inferSelect, keyof typeof columns>;

function settingsOf({ defaultVatRateBasisPoints, ...details }: Row): WorkspaceSettings {
  return { ...details, defaultVatRate: vatRateFromBasisPoints(defaultVatRateBasisPoints) };
}

function presentOrNull(value: string | null | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function validated(input: WorkspaceSettingsInput) {
  const companyName = input.companyName.trim();
  const country = input.country.trim().toUpperCase();
  const defaultVatRateBasisPoints = vatRateToBasisPoints(input.defaultVatRate);
  const fields: Partial<Record<keyof WorkspaceSettingsInput, string>> = {};
  if (!companyName) fields.companyName = "Enter the company name.";
  if (!knownCountryCodes.has(country)) fields.country = "Choose a country by its two-letter ISO code, such as NL.";
  if (defaultVatRateBasisPoints === undefined) {
    fields.defaultVatRate = "Enter a VAT rate from 0 to 100, with at most two decimals.";
  }
  if (Object.keys(fields).length > 0 || defaultVatRateBasisPoints === undefined) {
    throw new InvalidInput(fields);
  }
  return {
    companyName,
    street: presentOrNull(input.street),
    postalCode: presentOrNull(input.postalCode),
    city: presentOrNull(input.city),
    country,
    vatNumber: presentOrNull(input.vatNumber),
    defaultVatRateBasisPoints,
  };
}

export async function getWorkspaceSettings(database: Database, actor: Actor) {
  const [row] = await inWorkspace(database, actor.workspaceId, (transaction) =>
    transaction.select(columns).from(workspaces).where(eq(workspaces.id, actor.workspaceId)),
  );
  return settingsOf(row!);
}

export async function updateWorkspaceSettings(database: Database, actor: Actor, input: WorkspaceSettingsInput) {
  if (!roleAllows(actor.role, "admin")) throw new Forbidden();
  const values = validated(input);
  const [row] = await inWorkspace(database, actor.workspaceId, (transaction) =>
    transaction
      .update(workspaces)
      .set(values)
      .where(eq(workspaces.id, actor.workspaceId))
      .returning(columns),
  );
  return settingsOf(row!);
}

export async function defaultVatRateOf(transaction: Transaction, workspaceId: string) {
  const [row] = await transaction
    .select({ basisPoints: workspaces.defaultVatRateBasisPoints })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  return row!.basisPoints;
}

export async function sellerDetailsOf(transaction: Transaction, workspaceId: string) {
  const [row] = await transaction.select(sellerColumns).from(workspaces).where(eq(workspaces.id, workspaceId));
  return row!;
}
