import "server-only";
import { createApi, peppolTransportFrom, type Api } from "@huygen/api";
import { createClient } from "@huygen/api/client";
import { headers } from "next/headers";

const inProcessBaseUrl = "http://in-process";

const shared = globalThis as { huygenApi?: Api };

export function getApi() {
  shared.huygenApi ??= createApi({
    databaseUrl: requiredDatabaseUrl(),
    authSecret: process.env.BETTER_AUTH_SECRET,
    baseUrl: process.env.BETTER_AUTH_URL,
    viesUrl: process.env.VIES_URL,
    peppolTransport: peppolTransportFrom(process.env),
    recommandWebhookSecret: process.env.RECOMMAND_WEBHOOK_SECRET?.trim() || null,
  });
  return shared.huygenApi;
}

export async function serverClient() {
  const cookie = (await headers()).get("cookie");
  return createClient(inProcessBaseUrl, {
    headers: cookie ? { cookie } : {},
    fetch: async (input: RequestInfo | URL, init?: RequestInit) => getApi().fetch(new Request(input, init)),
  });
}

function requiredDatabaseUrl() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set. Start the app with `pnpm dev`, which provides a database.");
  }
  return url;
}
