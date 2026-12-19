import { accounts, and, desc, eq, type Database } from "@huygen/db";
import type { GenericOAuthConfig } from "better-auth/plugins";
import { CalendarAccessRefused, NoCalendarConnected, type Calendar, type ReadGoogleCalendar } from "../tracking/calendar/calendar";
import type { GoogleKeys } from "./google-sign-in";

export const googleCalendarProviderId = "google-calendar";

export const googleCalendarCallbackPath = `/api/auth/callback/${googleCalendarProviderId}`;

export const calendarConnectionStatuses = ["not_connected", "connected", "disconnected"] as const;

export type CalendarConnectionStatus = (typeof calendarConnectionStatuses)[number];

export interface CalendarConnection {
  provider: "google";
  status: CalendarConnectionStatus;
}

export function googleCalendarProvider(google: GoogleKeys): GenericOAuthConfig {
  return {
    providerId: googleCalendarProviderId,
    ...google,
    authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    scopes: ["openid", "email", "https://www.googleapis.com/auth/calendar.events.owned.readonly"],
    accessType: "offline",
    prompt: "consent",
    disableSignUp: true,
    disableImplicitSignUp: true,
  };
}

async function calendarAccountOf(database: Database, userId: string) {
  const [account] = await database
    .select({ id: accounts.id, refreshToken: accounts.refreshToken })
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

export type AccessTokenOf = (accountId: string, userId: string) => Promise<string>;

export function googleCalendarOf(database: Database, accessTokenOf: AccessTokenOf, read: ReadGoogleCalendar): Calendar {
  return {
    async eventsOf(userId, range) {
      const account = await calendarAccountOf(database, userId);
      if (!account?.refreshToken) throw new NoCalendarConnected();
      const accessToken = await accessTokenOf(account.id, userId).catch(async () => {
        await forgetTokens(database, account.id);
        throw new NoCalendarConnected();
      });
      return read(accessToken, range).catch(async (error: unknown) => {
        if (!(error instanceof CalendarAccessRefused)) throw error;
        await forgetTokens(database, account.id);
        throw new NoCalendarConnected();
      });
    },
  };
}
