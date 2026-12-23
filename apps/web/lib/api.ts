import "server-only";
import {
  activityConnectionsFrom,
  activityFrom,
  calendarFrom,
  calendarLinksFrom,
  createApi,
  emailTransportFrom,
  freeAccessDaysFrom,
  gitHubAppSlugFrom,
  gitHubSignInFrom,
  googleSignInFrom,
  linearConnectionFrom,
  microsoftSignInFrom,
  harvestAccountFrom,
  hostedFrom,
  keptActivity,
  keptCalendarLinks,
  peppolTransportFrom,
  referenceRatesFrom,
  signUpAttemptsFrom,
  signUpPolicyFrom,
  stripeBillingFrom,
  stripeConfigurationFrom,
  type Api,
  type KeptActivity,
  type KeptCalendarLinks,
} from "@huygen/api";
import { clientHeader, createClient } from "@huygen/api/client";
import { headers } from "next/headers";

const inProcessBaseUrl = "http://in-process";

const processWide = globalThis as {
  huygenPeppolTransport?: ReturnType<typeof peppolTransportFrom>;
  huygenEmailTransport?: ReturnType<typeof emailTransportFrom>;
  huygenKeptActivity?: KeptActivity;
  huygenKeptCalendarLinks?: KeptCalendarLinks;
};

let api: Api | undefined;

export function getApi() {
  processWide.huygenPeppolTransport ??= peppolTransportFrom(process.env);
  processWide.huygenEmailTransport ??= emailTransportFrom(process.env);
  processWide.huygenKeptActivity ??= keptActivity();
  processWide.huygenKeptCalendarLinks ??= keptCalendarLinks();
  api ??= createApi({
    databaseUrl: requiredDatabaseUrl(),
    authSecret: process.env.BETTER_AUTH_SECRET,
    baseUrl: process.env.BETTER_AUTH_URL,
    signUp: signUpPolicyFrom(process.env),
    signUpAttemptsPerHour: signUpAttemptsFrom(process.env),
    viesUrl: process.env.VIES_URL,
    peppolTransport: processWide.huygenPeppolTransport,
    recommandWebhookSecret: process.env.RECOMMAND_WEBHOOK_SECRET?.trim() || null,
    fetchReferenceRates: referenceRatesFrom(process.env),
    emailTransport: processWide.huygenEmailTransport,
    fetchHarvest: harvestAccountFrom(process.env),
    hosted: hostedFrom(process.env),
    stripe: stripeConfigurationFrom(process.env),
    billing: stripeBillingFrom(process.env) ?? undefined,
    freeAccessDays: freeAccessDaysFrom(process.env),
    google: googleSignInFrom(process.env),
    microsoft: microsoftSignInFrom(process.env),
    github: gitHubSignInFrom(process.env),
    gitHubAppSlug: gitHubAppSlugFrom(process.env),
    linear: linearConnectionFrom(process.env),
    calendar: calendarFrom(process.env),
    readCalendarLink: calendarLinksFrom(process.env) ?? undefined,
    activity: activityFrom(process.env),
    activityConnections: activityConnectionsFrom(process.env),
    keptActivity: processWide.huygenKeptActivity,
    keptCalendarLinks: processWide.huygenKeptCalendarLinks,
  });
  return api;
}

function forwarded(incoming: Headers) {
  const host = incoming.get("x-forwarded-host") ?? incoming.get("host");
  const values = {
    cookie: incoming.get("cookie"),
    [clientHeader]: "web",
    "x-forwarded-host": host,
    "x-forwarded-proto": incoming.get("x-forwarded-proto"),
  };
  return Object.fromEntries(Object.entries(values).filter((entry): entry is [string, string] => entry[1] !== null));
}

export async function serverClient() {
  return createClient(inProcessBaseUrl, {
    headers: forwarded(await headers()),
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
