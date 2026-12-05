import { clients, inWorkspace, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { rejectInvalid } from "../invalid-input";

export interface NewClient {
  name: string;
  street: string;
  postalCode: string;
  city: string;
  country: string;
}

const isoCountry = /^[A-Z]{2}$/;

function validated(input: NewClient): NewClient {
  const client = {
    name: input.name.trim(),
    street: input.street.trim(),
    postalCode: input.postalCode.trim(),
    city: input.city.trim(),
    country: input.country,
  };
  rejectInvalid<keyof NewClient>({
    name: client.name ? undefined : "A client needs a name.",
    street: client.street ? undefined : "A client needs a street.",
    postalCode: client.postalCode ? undefined : "A client needs a postal code.",
    city: client.city ? undefined : "A client needs a city.",
    country: isoCountry.test(client.country) ? undefined : "A client needs a country as a two-letter ISO code, such as NL.",
  });
  return client;
}

export async function addClient(database: Database, actor: Actor, input: NewClient) {
  const client = validated(input);
  const [added] = await inWorkspace(database, actor.workspaceId, (transaction) =>
    transaction
      .insert(clients)
      .values({ ...client, workspaceId: actor.workspaceId })
      .returning(),
  );
  return added!;
}
