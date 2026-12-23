import { and, asc, asMemberUser, calendarLinks, eq, isNull, type Database, type Transaction } from "@huygen/db";
import { lockAccount } from "../../identity/account-lock";
import type { Actor } from "../../identity/identity";
import { InvalidInput } from "../../invalid-input";
import { isUuid } from "../project";
import { NotACalendar, type CalendarFeed, type CalendarRange } from "./calendar";
import { calendarLinkFailures, calendarLinkRefusals, urlOfCalendarLink, type CalendarLinkReading, type ReadCalendarLink } from "./calendar-link";
import type { KeptCalendarLinks } from "./kept-calendar-links";

export interface CalendarLink {
  id: string;
  name: string;
  host: string;
  lastCharacters: string;
  addedAt: Date;
  stoppedWorkingAt: Date | null;
}

export interface CalendarLinkSource {
  read: ReadCalendarLink;
  nameIn: (text: string) => string | null;
  feedIn: (text: string, range: CalendarRange) => CalendarFeed;
}

export type LinkOwner = Pick<Actor, "userId">;

const mostLinks = 5;
const longestAddress = 2048;
const longestName = 200;
const shownCharacters = 4;

export const calendarLinkRefusalReasons = [...calendarLinkRefusals, ...calendarLinkFailures, "stopped_working", "too_many_links", "already_added"] as const;

export type CalendarLinkRefusalReason = (typeof calendarLinkRefusalReasons)[number];

const refusalMessages: Record<CalendarLinkRefusalReason, string> = {
  invalid_address: "This is not a link. Paste the whole link of your calendar.",
  not_https: "Huygen only reads links that start with https:// or webcal://.",
  not_public: "Huygen does not read links to a private network.",
  not_a_calendar: "There is no calendar at this link. Copy the link of the calendar itself, in the iCalendar format.",
  too_large: "This calendar is too large. Huygen reads calendars of at most 5 MB.",
  too_slow: "It took too long to read this calendar. Try again later.",
  too_many_redirects: "This link leads on to too many other links.",
  failed: "The calendar could not be reached. Check the link, or try again later.",
  stopped_working: "The calendar is not shared at this link. Check the link and the sharing at your calendar service.",
  too_many_links: `You have ${mostLinks} calendar links, the most Huygen keeps. Remove one first.`,
  already_added: "You added this link before.",
};

export class CalendarLinkRefused extends InvalidInput<"address"> {
  constructor(readonly reason: CalendarLinkRefusalReason) {
    super({ address: refusalMessages[reason] });
  }
}

export class CalendarLinkNotFound extends Error {
  constructor() {
    super("You have no such calendar link.");
  }
}

export type StoredLink = typeof calendarLinks.$inferSelect;

function shown({ id, name, address, createdAt, stoppedWorkingAt }: StoredLink): CalendarLink {
  return { id, name, host: new URL(address).host, lastCharacters: address.slice(-shownCharacters), addedAt: createdAt, stoppedWorkingAt };
}

function urlToStore(address: string) {
  const url = urlOfCalendarLink(address);
  if (!url?.host || url.href.length > longestAddress) throw new CalendarLinkRefused("invalid_address");
  url.username = "";
  url.password = "";
  url.hash = "";
  return url;
}

export function linksOf(transaction: Transaction, { userId }: LinkOwner) {
  return transaction.select().from(calendarLinks).where(eq(calendarLinks.userId, userId)).orderBy(asc(calendarLinks.createdAt), asc(calendarLinks.id));
}

async function refuseWithoutRoomFor(transaction: Transaction, owner: LinkOwner, address: string) {
  const links = await linksOf(transaction, owner);
  if (links.some((link) => link.address === address)) throw new CalendarLinkRefused("already_added");
  if (links.length >= mostLinks) throw new CalendarLinkRefused("too_many_links");
}

function textIn(reading: CalendarLinkReading) {
  if (reading.outcome === "calendar") return reading.text;
  throw new CalendarLinkRefused(reading.outcome === "stopped_working" ? "stopped_working" : reading.reason);
}

export function nameToShow(name: string | null, address: string) {
  const onOneLine = (name ?? "")
    .replace(/[\p{Cc}\s]+/gu, " ")
    .trim()
    .slice(0, longestName);
  return onOneLine || new URL(address).host;
}

function nameIn(source: CalendarLinkSource, text: string) {
  try {
    return source.nameIn(text);
  } catch (error) {
    if (error instanceof NotACalendar) throw new CalendarLinkRefused("not_a_calendar");
    throw error;
  }
}

async function insertLink(transaction: Transaction, link: typeof calendarLinks.$inferInsert) {
  const [added] = await transaction
    .insert(calendarLinks)
    .values(link)
    .returning()
    .catch(() => {
      throw new Error("The calendar link could not be stored.");
    });
  return added!;
}

export async function addCalendarLink(database: Database, owner: LinkOwner, source: CalendarLinkSource, given: string): Promise<CalendarLink> {
  const address = urlToStore(given).href;
  await asMemberUser(database, owner.userId, (transaction) => refuseWithoutRoomFor(transaction, owner, address));
  const name = nameToShow(nameIn(source, textIn(await source.read(address))), address);
  return asMemberUser(database, owner.userId, async (transaction) => {
    await lockAccount(transaction, owner.userId);
    await refuseWithoutRoomFor(transaction, owner, address);
    return shown(await insertLink(transaction, { userId: owner.userId, address, name }));
  });
}

export async function listCalendarLinks(database: Database, owner: LinkOwner): Promise<CalendarLink[]> {
  return (await asMemberUser(database, owner.userId, (transaction) => linksOf(transaction, owner))).map(shown);
}

export async function removeCalendarLink(database: Database, owner: LinkOwner, kept: KeptCalendarLinks, id: string): Promise<void> {
  if (!isUuid(id)) throw new CalendarLinkNotFound();
  await asMemberUser(database, owner.userId, async (transaction) => {
    const removed = await transaction
      .delete(calendarLinks)
      .where(and(eq(calendarLinks.userId, owner.userId), eq(calendarLinks.id, id)))
      .returning({ id: calendarLinks.id });
    if (removed.length === 0) throw new CalendarLinkNotFound();
  });
  kept.forgetLink(id);
}

export async function recordNameOfWorkingCalendarLink(database: Database, { id, userId }: StoredLink, name: string) {
  await asMemberUser(database, userId, (transaction) =>
    transaction
      .update(calendarLinks)
      .set({ name, stoppedWorkingAt: null })
      .where(and(eq(calendarLinks.userId, userId), eq(calendarLinks.id, id))),
  );
}

export async function recordStoppedCalendarLink(database: Database, { id, userId }: StoredLink) {
  await asMemberUser(database, userId, (transaction) =>
    transaction
      .update(calendarLinks)
      .set({ stoppedWorkingAt: new Date() })
      .where(and(eq(calendarLinks.userId, userId), eq(calendarLinks.id, id), isNull(calendarLinks.stoppedWorkingAt))),
  );
}

export async function forgetCalendarLinksOf(transaction: Transaction, userId: string) {
  await transaction.delete(calendarLinks).where(eq(calendarLinks.userId, userId));
}
