import { and, clients, eq, inWorkspace, type Database, type Transaction } from "@huygen/db";
import {
  fixedPeppolColumns,
  isValidPeppolIdentifier,
  peppolIdentifierProblem,
  peppolIdentifiersOf,
  trimmedPeppolIdentifier,
  type PeppolIdentifier,
} from "../billing/peppol-identifier";
import { isLanguage, languageProblem, type Language } from "../billing/language";
import { currencyProblem, isCurrency, type Currency } from "../currency";
import { emailAddressesProblem, isEmailAddress } from "../email-address";
import { suggestedTaxTreatment, type TaxTreatment } from "../billing/tax";
import type { Actor } from "../identity/identity";
import { sellerDetailsOf } from "../identity/workspace-settings";
import { rejectInvalid } from "../invalid-input";
import { isPaymentTerm, paymentTermProblem } from "../payment-term";

export interface ClientDetails {
  name: string;
  street: string;
  postalCode: string;
  city: string;
  country: string;
  vatNumber?: string | null | undefined;
  paymentTermDays?: number | null | undefined;
  fixedTaxTreatment?: TaxTreatment | null | undefined;
  fixedPeppolIdentifier?: PeppolIdentifier | null | undefined;
  buyerReference?: string | null | undefined;
  language?: Language | undefined;
  currency?: Currency | undefined;
  invoiceEmailAddresses?: string[] | undefined;
  attachEInvoice?: boolean | undefined;
}

function nonBlankDistinctAddresses(addresses: string[] | undefined) {
  return addresses && [...new Set(addresses.map((address) => address.trim()).filter((address) => address !== ""))];
}

const isoCountry = /^[A-Z]{2}$/;

export function validatedClient(input: ClientDetails) {
  const fixedPeppolIdentifier = trimmedPeppolIdentifier(input.fixedPeppolIdentifier);
  const client = {
    name: input.name.trim(),
    street: input.street.trim(),
    postalCode: input.postalCode.trim(),
    city: input.city.trim(),
    country: input.country,
    vatNumber: input.vatNumber?.trim() || null,
    paymentTermDays: input.paymentTermDays ?? null,
    ...fixedTaxTreatmentColumns(input.fixedTaxTreatment ?? null),
    ...fixedPeppolColumns(fixedPeppolIdentifier),
    buyerReference: input.buyerReference?.trim() || null,
    language: input.language,
    currency: input.currency,
    invoiceEmailAddresses: nonBlankDistinctAddresses(input.invoiceEmailAddresses),
    attachEInvoice: input.attachEInvoice,
  };
  rejectInvalid<keyof ClientDetails>({
    name: client.name ? undefined : "A client needs a name.",
    street: client.street ? undefined : "A client needs a street.",
    postalCode: client.postalCode ? undefined : "A client needs a postal code.",
    city: client.city ? undefined : "A client needs a city.",
    country: isoCountry.test(client.country) ? undefined : "A client needs a country as a two-letter ISO code, such as NL.",
    paymentTermDays:
      client.paymentTermDays === null || isPaymentTerm(client.paymentTermDays) ? undefined : paymentTermProblem,
    fixedTaxTreatment:
      client.fixedTaxTreatment === "exempt" && !client.fixedTaxExemptionReason
        ? "An exempt treatment needs the reason that goes on the invoice."
        : undefined,
    fixedPeppolIdentifier: isValidPeppolIdentifier(fixedPeppolIdentifier) ? undefined : peppolIdentifierProblem,
    language: client.language === undefined || isLanguage(client.language) ? undefined : languageProblem,
    currency: client.currency === undefined || isCurrency(client.currency) ? undefined : currencyProblem,
    invoiceEmailAddresses: client.invoiceEmailAddresses?.every(isEmailAddress) === false ? emailAddressesProblem : undefined,
  });
  return client;
}

function fixedTaxTreatmentColumns(treatment: TaxTreatment | null) {
  return {
    fixedTaxTreatment: treatment?.kind ?? null,
    fixedTaxExemptionReason: treatment?.kind === "exempt" ? treatment.reason.trim() : null,
  };
}

type FixedTaxTreatmentColumns = ReturnType<typeof fixedTaxTreatmentColumns>;

function fixedTaxTreatmentOf({ fixedTaxTreatment: kind, fixedTaxExemptionReason: reason }: FixedTaxTreatmentColumns): TaxTreatment | null {
  if (kind === null) return null;
  if (kind !== "exempt") return { kind };
  if (reason === null) throw new Error("An exempt client has no exemption reason.");
  return { kind, reason };
}

type ClientRow = typeof clients.$inferSelect;

export interface ClientName {
  id: string;
  name: string;
}

export type PresentedClient = ReturnType<typeof presentedClient<ClientRow>>;

const clientsHaveNoRegistrationNumber = { companyRegistrationNumber: null };

function peppolIdentifiersOfClient(client: Pick<ClientRow, "country" | "vatNumber" | "fixedPeppolScheme" | "fixedPeppolValue">) {
  return peppolIdentifiersOf(client, { ...client, ...clientsHaveNoRegistrationNumber });
}

export function auditValuesOfClient(client: ClientRow) {
  const {
    name,
    street,
    postalCode,
    city,
    country,
    vatNumber,
    paymentTermDays,
    buyerReference,
    language,
    currency,
    invoiceEmailAddresses,
    attachEInvoice,
  } = client;
  return {
    name,
    street,
    postalCode,
    city,
    country,
    vatNumber,
    paymentTermDays,
    fixedTaxTreatment: fixedTaxTreatmentOf(client),
    ...peppolIdentifiersOfClient(client),
    buyerReference,
    language,
    currency,
    invoiceEmailAddresses,
    attachEInvoice,
  };
}

function presentedClient<Client extends ClientRow>(workspaceCountry: string | null, client: Client) {
  return {
    ...client,
    currency: client.currency as Currency,
    fixedTaxTreatment: fixedTaxTreatmentOf(client),
    suggestedTaxTreatment: suggestedTaxTreatmentOf(workspaceCountry, client),
    ...peppolIdentifiersOfClient(client),
  };
}

function selectClient(transaction: Transaction, workspaceId: string, clientId: string) {
  return transaction
    .select({ id: clients.id, name: clients.name, currency: clients.currency })
    .from(clients)
    .where(and(eq(clients.workspaceId, workspaceId), eq(clients.id, clientId)));
}

function namedClientOf(client: { id: string; name: string; currency: string } | undefined) {
  return client && { id: client.id, name: client.name, currency: client.currency as Currency };
}

export async function findClient(transaction: Transaction, workspaceId: string, clientId: string) {
  const [client] = await selectClient(transaction, workspaceId, clientId);
  return namedClientOf(client);
}

export async function lockClientAgainstCurrencyChange(transaction: Transaction, workspaceId: string, clientId: string) {
  const [client] = await selectClient(transaction, workspaceId, clientId).for("share");
  return namedClientOf(client);
}

export async function clientDetailsOf(transaction: Transaction, workspaceId: string, clientId: string) {
  const [client] = await transaction
    .select({
      name: clients.name,
      street: clients.street,
      postalCode: clients.postalCode,
      city: clients.city,
      country: clients.country,
      vatNumber: clients.vatNumber,
      paymentTermDays: clients.paymentTermDays,
      fixedPeppolScheme: clients.fixedPeppolScheme,
      fixedPeppolValue: clients.fixedPeppolValue,
      buyerReference: clients.buyerReference,
    })
    .from(clients)
    .where(and(eq(clients.workspaceId, workspaceId), eq(clients.id, clientId)));
  const { fixedPeppolScheme, fixedPeppolValue, ...details } = client!;
  return { ...details, peppolIdentifier: peppolIdentifiersOfClient({ ...details, fixedPeppolScheme, fixedPeppolValue }).peppolIdentifier };
}

export async function workspaceCountryOf(transaction: Transaction, workspaceId: string) {
  return (await sellerDetailsOf(transaction, workspaceId)).country;
}

export function suggestedTaxTreatmentOf(workspaceCountry: string | null, client: { country: string; vatNumber: string | null }) {
  return suggestedTaxTreatment({ workspaceCountry, clientCountry: client.country, hasVatNumber: client.vatNumber !== null });
}

export async function presentedClients<Client extends ClientRow>(transaction: Transaction, workspaceId: string, rows: Client[]) {
  const workspaceCountry = await workspaceCountryOf(transaction, workspaceId);
  return rows.map((client) => presentedClient(workspaceCountry, client));
}

export async function withTaxTreatments<Client extends ClientRow>(database: Database, actor: Actor, client: Client) {
  const [presented] = await inWorkspace(database, actor.workspaceId, (transaction) =>
    presentedClients(transaction, actor.workspaceId, [client]),
  );
  return presented!;
}

export async function taxTreatmentOfClient(transaction: Transaction, workspaceId: string, clientId: string) {
  const [client] = await transaction
    .select({
      country: clients.country,
      vatNumber: clients.vatNumber,
      fixedTaxTreatment: clients.fixedTaxTreatment,
      fixedTaxExemptionReason: clients.fixedTaxExemptionReason,
    })
    .from(clients)
    .where(and(eq(clients.workspaceId, workspaceId), eq(clients.id, clientId)));
  return fixedTaxTreatmentOf(client!) ?? suggestedTaxTreatmentOf(await workspaceCountryOf(transaction, workspaceId), client!);
}

export async function peppolIdentifierOfClient(transaction: Transaction, workspaceId: string, clientId: string) {
  const [client] = await transaction
    .select()
    .from(clients)
    .where(and(eq(clients.workspaceId, workspaceId), eq(clients.id, clientId)));
  return peppolIdentifiersOfClient(client!).peppolIdentifier;
}

export async function currencyOfClient(transaction: Transaction, workspaceId: string, clientId: string) {
  const [client] = await transaction
    .select({ currency: clients.currency })
    .from(clients)
    .where(and(eq(clients.workspaceId, workspaceId), eq(clients.id, clientId)));
  return client!.currency as Currency;
}

export async function languageOfClient(transaction: Transaction, workspaceId: string, clientId: string) {
  const [client] = await transaction
    .select({ language: clients.language })
    .from(clients)
    .where(and(eq(clients.workspaceId, workspaceId), eq(clients.id, clientId)));
  return client!.language;
}

export async function invoiceEmailSettingsOfClient(transaction: Transaction, workspaceId: string, clientId: string) {
  const [client] = await transaction
    .select({ invoiceEmailAddresses: clients.invoiceEmailAddresses, attachEInvoice: clients.attachEInvoice })
    .from(clients)
    .where(and(eq(clients.workspaceId, workspaceId), eq(clients.id, clientId)));
  return client!;
}
