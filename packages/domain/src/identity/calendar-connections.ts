import { accounts, calendarProviders, type CalendarProvider, type Database } from "@huygen/db";
import type { GenericOAuthConfig } from "better-auth/plugins";
import { CalendarAccessRefused, CalendarUnavailable, NoCalendarConnected, type Calendar, type ReadCalendar } from "../tracking/calendar/calendar";
import { revokeGrant } from "./grant-revocation";
import { connectionOfUser, connectionStatusOf, readThroughConnection, storedTokens, type ConnectionStatus } from "./provider-connection";
import type { TokenEndpoint } from "./provider-tokens";
import type { ProviderKeys } from "./social-sign-in";

export interface CalendarConnection {
  provider: CalendarProvider;
  status: ConnectionStatus;
}

export type CalendarReaders = Record<CalendarProvider, ReadCalendar>;

interface CalendarAccess extends TokenEndpoint {
  oauth: Omit<GenericOAuthConfig, "providerId" | "clientId" | "clientSecret" | "tokenUrl">;
}

const microsoftScopes = ["offline_access", "Calendars.Read"];

const calendarAccess: Record<CalendarProvider, CalendarAccess> = {
  google: {
    tokenUrl: "https://oauth2.googleapis.com/token",
    oauth: {
      authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth",
      scopes: ["openid", "email", "https://www.googleapis.com/auth/calendar.events.owned.readonly"],
      accessType: "offline",
      prompt: "consent",
    },
  },
  microsoft: {
    tokenUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    refreshScope: microsoftScopes.join(" "),
    oauth: {
      authorizationUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
      userInfoUrl: "https://graph.microsoft.com/oidc/userinfo",
      scopes: ["openid", "email", ...microsoftScopes],
      prompt: "select_account",
    },
  },
};

export function calendarProviderIdOf(provider: CalendarProvider) {
  return `${provider}-calendar`;
}

export function calendarOfProviderId(providerId: string): CalendarProvider | undefined {
  return calendarProviders.find((provider) => calendarProviderIdOf(provider) === providerId);
}

export function calendarOAuthProvider(provider: CalendarProvider, keys: ProviderKeys): GenericOAuthConfig {
  const { tokenUrl, oauth } = calendarAccess[provider];
  return {
    providerId: calendarProviderIdOf(provider),
    ...keys,
    tokenUrl,
    ...oauth,
    disableSignUp: true,
    disableImplicitSignUp: true,
  };
}

export function calendarStatusOf(database: Database, provider: CalendarProvider, userId: string) {
  return connectionStatusOf(database, calendarProviderIdOf(provider), userId);
}

export async function disconnectCalendar(database: Database, provider: CalendarProvider, userId: string) {
  const ofThisCalendar = connectionOfUser(calendarProviderIdOf(provider), userId);
  const stored = await database.select(storedTokens).from(accounts).where(ofThisCalendar);
  for (const tokens of stored) await revokeGrant({ provider, tokens });
  await database.delete(accounts).where(ofThisCalendar);
}

export function connectedCalendarOf(database: Database, provider: CalendarProvider, keys: ProviderKeys, read: ReadCalendar): Calendar {
  const { tokenUrl, refreshScope } = calendarAccess[provider];
  const connection = {
    providerId: calendarProviderIdOf(provider),
    tokenUrl,
    ...(refreshScope ? { refreshScope } : {}),
    keys,
    problems: { notConnected: NoCalendarConnected, unavailable: CalendarUnavailable, accessRefused: CalendarAccessRefused },
  };
  return {
    async eventsOf(userId, range) {
      const events = await readThroughConnection(database, connection, userId, (accessToken) => read(accessToken, range));
      return events.map((event) => ({ ...event, calendar: provider, calendarName: null }));
    },
  };
}
