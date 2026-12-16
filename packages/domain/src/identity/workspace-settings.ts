import { eq, inWorkspace, workspaces, type Database, type Transaction } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { allDraftsFollowTheirClients } from "../billing/follow-client";
import {
  fixedPeppolColumns,
  isValidPeppolIdentifier,
  peppolIdentifierProblem,
  peppolIdentifiersOf,
  trimmedPeppolIdentifier,
  type PeppolIdentifier,
} from "../billing/peppol-identifier";
import { isLanguage, languageOfNewClient, languageProblem, type Language } from "../billing/language";
import { currencyProblem, isCurrency, type Currency } from "../currency";
import { vatRateFromBasisPoints, vatRateProblem, vatRateToBasisPoints } from "../billing/vat-rate";
import { emailAddressProblem, isEmailAddress } from "../email-address";
import { InvalidInput } from "../invalid-input";
import { isPaymentTerm, paymentTermProblem } from "../payment-term";
import { countryCodes } from "./country-codes";
import { compactCode, isValidIban } from "./iban";
import type { Actor } from "./identity";
import { refuseUnlessAdmin } from "./admins-only";

export interface WorkspaceSettings {
  companyName: string | null;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  country: string | null;
  vatNumber: string | null;
  defaultVatRate: string;
  taxName: string;
  legalName: string | null;
  companyRegistrationNumber: string | null;
  iban: string | null;
  bic: string | null;
  paymentTermDays: number;
  fixedPeppolIdentifier: PeppolIdentifier | null;
  derivedPeppolIdentifier: PeppolIdentifier | null;
  peppolIdentifier: PeppolIdentifier | null;
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  defaultLanguage: Language;
  defaultCurrency: Currency;
  invoiceEmailAddress: string | null;
}

export interface WorkspaceSettingsInput {
  companyName: string;
  street?: string | null | undefined;
  postalCode?: string | null | undefined;
  city?: string | null | undefined;
  country?: string | null | undefined;
  vatNumber?: string | null | undefined;
  defaultVatRate: string;
  taxName: string;
  legalName?: string | null | undefined;
  companyRegistrationNumber?: string | null | undefined;
  iban?: string | null | undefined;
  bic?: string | null | undefined;
  paymentTermDays: number;
  fixedPeppolIdentifier?: PeppolIdentifier | null | undefined;
  contactName?: string | null | undefined;
  contactPhone?: string | null | undefined;
  contactEmail?: string | null | undefined;
  defaultLanguage?: Language | undefined;
  defaultCurrency?: Currency | undefined;
  invoiceEmailAddress?: string | undefined;
}

const maxTaxNameLength = 30;

const knownCountryCodes = new Set(countryCodes);

const sellerColumns = {
  companyName: workspaces.companyName,
  street: workspaces.street,
  postalCode: workspaces.postalCode,
  city: workspaces.city,
  country: workspaces.country,
  vatNumber: workspaces.vatNumber,
  taxName: workspaces.taxName,
  legalName: workspaces.legalName,
  companyRegistrationNumber: workspaces.companyRegistrationNumber,
  iban: workspaces.iban,
  bic: workspaces.bic,
  paymentTermDays: workspaces.paymentTermDays,
};

const columns = {
  ...sellerColumns,
  defaultVatRateBasisPoints: workspaces.defaultVatRateBasisPoints,
  fixedPeppolScheme: workspaces.fixedPeppolScheme,
  fixedPeppolValue: workspaces.fixedPeppolValue,
  contactName: workspaces.contactName,
  contactPhone: workspaces.contactPhone,
  contactEmail: workspaces.contactEmail,
  defaultLanguage: workspaces.defaultLanguage,
  defaultCurrency: workspaces.defaultCurrency,
  invoiceEmailAddress: workspaces.invoiceEmailAddress,
};

type Row = Pick<typeof workspaces.$inferSelect, keyof typeof columns>;

function settingsOf({ defaultVatRateBasisPoints, fixedPeppolScheme, fixedPeppolValue, defaultCurrency, ...details }: Row): WorkspaceSettings {
  return {
    ...details,
    defaultCurrency: defaultCurrency as Currency,
    defaultVatRate: vatRateFromBasisPoints(defaultVatRateBasisPoints),
    ...peppolIdentifiersOf({ fixedPeppolScheme, fixedPeppolValue }, details),
  };
}

function presentOrNull(value: string | null | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function validated(input: WorkspaceSettingsInput) {
  const companyName = input.companyName.trim();
  const country = presentOrNull(input.country)?.toUpperCase() ?? null;
  const taxName = input.taxName.trim();
  const defaultVatRateBasisPoints = vatRateToBasisPoints(input.defaultVatRate);
  const iban = input.iban?.trim() ? compactCode(input.iban) : null;
  const fixedPeppolIdentifier = trimmedPeppolIdentifier(input.fixedPeppolIdentifier);
  const contactEmail = presentOrNull(input.contactEmail);
  const invoiceEmailAddress = input.invoiceEmailAddress?.trim();
  const fields: Partial<Record<keyof WorkspaceSettingsInput, string>> = {};
  if (!companyName) fields.companyName = "Enter the company name.";
  if (country !== null && !knownCountryCodes.has(country)) fields.country = "Choose a country by its two-letter ISO code, such as NL.";
  if (!taxName) fields.taxName = "Enter the name of the tax, such as VAT.";
  else if (taxName.length > maxTaxNameLength) fields.taxName = `Keep the tax name to ${maxTaxNameLength} characters or fewer.`;
  if (defaultVatRateBasisPoints === undefined) {
    fields.defaultVatRate = vatRateProblem;
  }
  if (iban !== null && !isValidIban(iban)) fields.iban = "Enter a valid IBAN, such as NL91 ABNA 0417 1643 00.";
  if (!isPaymentTerm(input.paymentTermDays)) fields.paymentTermDays = paymentTermProblem;
  if (!isValidPeppolIdentifier(fixedPeppolIdentifier)) fields.fixedPeppolIdentifier = peppolIdentifierProblem;
  if (contactEmail !== null && !isEmailAddress(contactEmail)) fields.contactEmail = emailAddressProblem;
  if (invoiceEmailAddress !== undefined && !isEmailAddress(invoiceEmailAddress)) fields.invoiceEmailAddress = emailAddressProblem;
  if (input.defaultLanguage !== undefined && !isLanguage(input.defaultLanguage)) fields.defaultLanguage = languageProblem;
  if (input.defaultCurrency !== undefined && !isCurrency(input.defaultCurrency)) fields.defaultCurrency = currencyProblem;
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
    taxName,
    legalName: presentOrNull(input.legalName),
    companyRegistrationNumber: presentOrNull(input.companyRegistrationNumber),
    iban,
    bic: input.bic?.trim() ? compactCode(input.bic) : null,
    paymentTermDays: input.paymentTermDays,
    ...fixedPeppolColumns(fixedPeppolIdentifier),
    contactName: presentOrNull(input.contactName),
    contactPhone: presentOrNull(input.contactPhone),
    contactEmail,
    defaultLanguage: input.defaultLanguage,
    defaultCurrency: input.defaultCurrency,
    invoiceEmailAddress,
  };
}

export async function getWorkspaceSettings(database: Database, actor: Actor) {
  refuseUnlessAdmin(actor, "settings");
  const [row] = await inWorkspace(database, actor.workspaceId, (transaction) =>
    transaction.select(columns).from(workspaces).where(eq(workspaces.id, actor.workspaceId)),
  );
  return settingsOf(row!);
}

export async function updateWorkspaceSettings(database: Database, actor: Actor, input: WorkspaceSettingsInput) {
  refuseUnlessAdmin(actor, "settings");
  const values = validated(input);
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const [before] = await transaction
      .select(columns)
      .from(workspaces)
      .where(eq(workspaces.id, actor.workspaceId))
      .for("update");
    const [after] = await transaction
      .update(workspaces)
      .set(values)
      .where(eq(workspaces.id, actor.workspaceId))
      .returning(columns);
    const settings = settingsOf(after!);
    await recordAudit(transaction, actor, {
      action: "workspace.settings_changed",
      subjectId: actor.workspaceId,
      before: settingsOf(before!),
      after: settings,
    });
    if (before!.country !== settings.country) await allDraftsFollowTheirClients(transaction, actor);
    return settings;
  });
}

export async function defaultVatRateOf(transaction: Transaction, workspaceId: string) {
  const [row] = await transaction
    .select({ basisPoints: workspaces.defaultVatRateBasisPoints })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  return row!.basisPoints;
}

export async function sellerDetailsOf(transaction: Transaction, workspaceId: string) {
  const [row] = await transaction
    .select({
      ...sellerColumns,
      fixedPeppolScheme: workspaces.fixedPeppolScheme,
      fixedPeppolValue: workspaces.fixedPeppolValue,
      contactName: workspaces.contactName,
      contactPhone: workspaces.contactPhone,
      contactEmail: workspaces.contactEmail,
    })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  const { fixedPeppolScheme, fixedPeppolValue, ...details } = row!;
  return { ...details, peppolIdentifier: peppolIdentifiersOf({ fixedPeppolScheme, fixedPeppolValue }, details).peppolIdentifier };
}

export async function newClientDefaultsIn(transaction: Transaction, workspaceId: string) {
  const [row] = await transaction
    .select({ country: workspaces.country, defaultLanguage: workspaces.defaultLanguage, defaultCurrency: workspaces.defaultCurrency })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  return { language: languageOfNewClient(row!), currency: row!.defaultCurrency as Currency };
}

export async function invoiceEmailSenderOf(transaction: Transaction, workspaceId: string) {
  const [row] = await transaction
    .select({ name: workspaces.companyName, replyTo: workspaces.invoiceEmailAddress })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  return row!;
}
