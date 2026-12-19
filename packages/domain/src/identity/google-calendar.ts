import { accounts, and, desc, eq, type CalendarProvider, type Database } from "@huygen/db";
import type { GenericOAuthConfig } from "better-auth/plugins";
import { CalendarAccessRefused, CalendarUnavailable, NoCalendarConnected, type Calendar, type ReadGoogleCalendar } from "../tracking/calendar/calendar";
import type { ProviderKeys } from "./social-sign-in";

export const googleCalendarProviderId = "google-calendar";

export const googleCalendarCallbackPath = `/api/auth/callback/${googleCalendarProviderId}`;

export const calendarConnectionStatuses = ["not_connected", "connected", "disconnected"] as const;

export type CalendarConnectionStatus = (typeof calendarConnectionStatuses)[number];

export interface CalendarConnection {
  provider: CalendarProvider;
  status: CalendarConnectionStatus;
}

const tokenUrl = "https://oauth2.googleapis.com/token";

const timeoutMilliseconds = 30_000;

const refreshAheadMilliseconds = 60_000;

export function googleCalendarProvider(google: ProviderKeys): GenericOAuthConfig {
  return {
    providerId: googleCalendarProviderId,
    ...google,
    authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl,
    scopes: ["openid", "email", "https://www.googleapis.com/auth/calendar.events.owned.readonly"],
    accessType: "offline",
    prompt: "consent",
    disableSignUp: true,
    disableImplicitSignUp: true,
  };
}

async function calendarAccountOf(database: Database, userId: string) {
  const [account] = await database
    .select({ id: accounts.id, accessToken: accounts.accessToken, accessTokenExpiresAt: accounts.accessTokenExpiresAt, refreshToken: accounts.refreshToken })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), eq(accounts.providerId, googleCalendarProviderId)))
    .orderBy(desc(accounts.updatedAt))
    .limit(1);
  return account;
}

export async function googleCalendarStatusOf(database: Database, userId: string): Promise<CalendarConnectionStatus> {
  const account = await calendarAccountOf(database, userId);
  if (!account) return "not_connected";
  return account.refreshToken ? "connected" : "disconnected";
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

async function refreshed(database: Database, google: ProviderKeys, account: CalendarAccount) {
  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: account.refreshToken, client_id: google.clientId, client_secret: google.clientSecret }),
    signal: AbortSignal.timeout(timeoutMilliseconds),
  }).catch(() => {
    throw new CalendarUnavailable();
  });
  const answer = (await response.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (answer.error === "invalid_grant") {
    await forgetTokens(database, account.id);
    throw new NoCalendarConnected();
  }
  if (!response.ok || !answer.access_token) throw new CalendarUnavailable();
  const accessTokenExpiresAt = new Date(Date.now() + (answer.expires_in ?? 3600) * 1000);
  await database.update(accounts).set({ accessToken: answer.access_token, accessTokenExpiresAt }).where(eq(accounts.id, account.id));
  return answer.access_token;
}

export function googleCalendarOf(database: Database, google: ProviderKeys, read: ReadGoogleCalendar): Calendar {
  return {
    async eventsOf(userId, range) {
      const account = await calendarAccountOf(database, userId);
      if (!account?.refreshToken) throw new NoCalendarConnected();
      const connected = { ...account, refreshToken: account.refreshToken };
      const stored = freshAccessTokenOf(connected);
      const readWith = async (accessToken: string) => read(accessToken, range);
      const readAfterRefreshing = async () =>
        readWith(await refreshed(database, google, connected)).catch(async (error: unknown) => {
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
