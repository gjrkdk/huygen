import { and, clients, eq, type Transaction } from "@huygen/db";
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
}

const isoCountry = /^[A-Z]{2}$/;

export function validatedClient(input: ClientDetails) {
  const client = {
    name: input.name.trim(),
    street: input.street.trim(),
    postalCode: input.postalCode.trim(),
    city: input.city.trim(),
    country: input.country,
    vatNumber: input.vatNumber?.trim() || null,
    paymentTermDays: input.paymentTermDays ?? null,
  };
  rejectInvalid<keyof ClientDetails>({
    name: client.name ? undefined : "A client needs a name.",
    street: client.street ? undefined : "A client needs a street.",
    postalCode: client.postalCode ? undefined : "A client needs a postal code.",
    city: client.city ? undefined : "A client needs a city.",
    country: isoCountry.test(client.country) ? undefined : "A client needs a country as a two-letter ISO code, such as NL.",
    paymentTermDays:
      client.paymentTermDays === null || isPaymentTerm(client.paymentTermDays) ? undefined : paymentTermProblem,
  });
  return client;
}

export function auditValuesOfClient({ name, street, postalCode, city, country, vatNumber, paymentTermDays }: Required<ClientDetails>) {
  return { name, street, postalCode, city, country, vatNumber, paymentTermDays };
}

export async function findClient(transaction: Transaction, workspaceId: string, clientId: string) {
  const [client] = await transaction
    .select({ id: clients.id, name: clients.name })
    .from(clients)
    .where(and(eq(clients.workspaceId, workspaceId), eq(clients.id, clientId)));
  return client;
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
    })
    .from(clients)
    .where(and(eq(clients.workspaceId, workspaceId), eq(clients.id, clientId)));
  return client!;
}
