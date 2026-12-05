import { clients, inWorkspace, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { InvalidClient } from "./invalid-client";

export interface NewClient {
  name: string;
  street: string;
  postalCode: string;
  city: string;
  country: string;
}

const requiredText = [
  ["name", "a name"],
  ["street", "a street"],
  ["postalCode", "a postal code"],
  ["city", "a city"],
] as const;

const isoCountry = /^[A-Z]{2}$/;

function validated(input: NewClient): NewClient {
  const client = {
    name: input.name.trim(),
    street: input.street.trim(),
    postalCode: input.postalCode.trim(),
    city: input.city.trim(),
    country: input.country,
  };
  for (const [field, description] of requiredText) {
    if (!client[field]) throw new InvalidClient(`A client needs ${description}.`);
  }
  if (!isoCountry.test(client.country)) {
    throw new InvalidClient("A client needs a country as a two-letter ISO code, such as NL.");
  }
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
