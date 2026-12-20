import { accounts, and, calendarProviders, desc, eq, type CalendarProvider, type Database } from "@huygen/db";
import type { GenericOAuthConfig } from "better-auth/plugins";
import { CalendarAccessRefused, CalendarUnavailable, NoCalendarConnected, type Calendar, type ReadCalendar } from "../tracking/calendar/calendar";
import { revokeGrant } from "./grant-revocation";
import type { ProviderKeys } from "./social-sign-in";

export const calendarConnectionStatuses = ["not_connected", "connected", "disconnected"] as const;

export type CalendarConnectionStatus = (typeof calendarConnectionStatuses)[number];

export interface CalendarConnection {
  provider: CalendarProvider;
  status: CalendarConnectionStatus;
}

export type CalendarReaders = Record<CalendarProvider, ReadCalendar>;

interface CalendarAccess {
  tokenUrl: string;
  refreshScope?: string;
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

const timeoutMilliseconds = 30_000;

const grantNoLongerWorks = ["invalid_grant", "interaction_required"];

const refreshAheadMilliseconds = 60_000;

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

async function calendarAccountOf(database: Database, provider: CalendarProvider, userId: string) {
  const [account] = await database
    .select({ id: accounts.id, accessToken: accounts.accessToken, accessTokenExpiresAt: accounts.accessTokenExpiresAt, refreshToken: accounts.refreshToken })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), eq(accounts.providerId, calendarProviderIdOf(provider))))
    .orderBy(desc(accounts.updatedAt))
    .limit(1);
  return account;
}

export async function calendarStatusOf(database: Database, provider: CalendarProvider, userId: string): Promise<CalendarConnectionStatus> {
  const account = await calendarAccountOf(database, provider, userId);
  if (!account) return "not_connected";
  return account.refreshToken ? "connected" : "disconnected";
}

export async function disconnectCalendar(database: Database, provider: CalendarProvider, userId: string) {
  const ofThisCalendar = and(eq(accounts.userId, userId), eq(accounts.providerId, calendarProviderIdOf(provider)));
  const stored = await database.select({ accessToken: accounts.accessToken, refreshToken: accounts.refreshToken }).from(accounts).where(ofThisCalendar);
  for (const { accessToken, refreshToken } of stored) {
    const token = refreshToken ?? accessToken;
    if (token) await revokeGrant({ provider, token });
  }
  await database.delete(accounts).where(ofThisCalendar);
}

async function forgetTokens(database: Database, accountId: string) {
  await database
    .update(accounts)
    .set({ accessToken: null, refreshToken: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null })
    .where(eq(accounts.id, accountId));
}

type CalendarAccount = NonNullable<Awaited<ReturnType<typeof calendarAccountOf>>> & { refreshToken: string };

function freshAccessTokenOf({ accessToken, accessTokenExpiresAt }: CalendarAccount) {
  const fresh = accessToken !== null && accessTokenExpiresAt !== null && accessTokenExpiresAt.getTime() - Date.now() > refreshAheadMilliseconds;
  return fresh ? accessToken : null;
}

interface RefreshAnswer {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  error?: string;
}

async function refreshed(database: Database, provider: CalendarProvider, keys: ProviderKeys, account: CalendarAccount) {
  const { tokenUrl, refreshScope } = calendarAccess[provider];
  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: account.refreshToken,
      client_id: keys.clientId,
      client_secret: keys.clientSecret,
      ...(refreshScope ? { scope: refreshScope } : {}),
    }),
    signal: AbortSignal.timeout(timeoutMilliseconds),
  }).catch(() => {
    throw new CalendarUnavailable();
  });
  const answer = (await response.json().catch(() => ({}))) as RefreshAnswer;
  if (answer.error && grantNoLongerWorks.includes(answer.error)) {
    await forgetTokens(database, account.id);
    throw new NoCalendarConnected();
  }
  if (!response.ok || !answer.access_token) throw new CalendarUnavailable();
  const accessTokenExpiresAt = new Date(Date.now() + (answer.expires_in ?? 3600) * 1000);
  await database
    .update(accounts)
    .set({ accessToken: answer.access_token, accessTokenExpiresAt, ...(answer.refresh_token ? { refreshToken: answer.refresh_token } : {}) })
    .where(eq(accounts.id, account.id));
  return answer.access_token;
}

export function connectedCalendarOf(database: Database, provider: CalendarProvider, keys: ProviderKeys, read: ReadCalendar): Calendar {
  return {
    async eventsOf(userId, range) {
      const account = await calendarAccountOf(database, provider, userId);
      if (!account?.refreshToken) throw new NoCalendarConnected();
      const connected = { ...account, refreshToken: account.refreshToken };
      const stored = freshAccessTokenOf(connected);
      const readWith = async (accessToken: string) => (await read(accessToken, range)).map((event) => ({ ...event, calendar: provider }));
      const readAfterRefreshing = async () =>
        readWith(await refreshed(database, provider, keys, connected)).catch(async (error: unknown) => {
          if (!(error instanceof CalendarAccessRefused)) throw error;
          await forgetTokens(database, account.id);
          throw new NoCalendarConnected();
        });
      if (stored === null) return readAfterRefreshing();
      return readWith(stored).catch((error: unknown) => {
        if (!(error instanceof CalendarAccessRefused)) throw error;
        return readAfterRefreshing();
      });
    },
  };
}
