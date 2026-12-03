import "server-only";
import { createApi, type Api } from "@huygen/api";
import { createClient } from "@huygen/api/client";

const inProcessBaseUrl = "http://in-process";

let api: Api | undefined;

export function getApi() {
  api ??= createApi({ databaseUrl: requiredDatabaseUrl() });
  return api;
}

export function serverClient() {
  return createClient(inProcessBaseUrl, {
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
