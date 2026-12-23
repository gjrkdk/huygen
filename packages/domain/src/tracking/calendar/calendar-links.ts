import { and, asc, asMemberUser, calendarLinks, eq, type Database, type Transaction } from "@huygen/db";
import { lockAccount } from "../../identity/account-lock";
import type { Actor } from "../../identity/identity";
import { InvalidInput } from "../../invalid-input";
import { isUuid } from "../project";
import { NotACalendar } from "./calendar";
import { urlOfCalendarLink, type CalendarLinkReading, type ReadCalendarLink } from "./calendar-link";

export interface CalendarLink {
  id: string;
  name: string;
  host: string;
  lastCharacters: string;
  addedAt: Date;
}

export interface CalendarLinkSource {
  read: ReadCalendarLink;
  nameIn: (text: string) => string | null;
}

type LinkOwner = Pick<Actor, "userId">;

const mostLinks = 5;
const longestAddress = 2048;
const longestName = 200;
const shownCharacters = 4;

export const calendarLinkRefusalReasons = [
  "invalid_address",
  "not_https",
  "not_public",
  "not_a_calendar",
  "too_large",
  "too_slow",
  "too_many_redirects",
  "failed",
  "stopped_working",
  "too_many_links",
  "already_added",
] as const;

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

type StoredLink = typeof calendarLinks.$inferSelect;

function shown({ id, name, address, createdAt }: StoredLink): CalendarLink {
  return { id, name, host: new URL(address).host, lastCharacters: address.slice(-shownCharacters), addedAt: createdAt };
}

function urlToStore(address: string) {
  const url = urlOfCalendarLink(address);
  if (!url?.host || url.href.length > longestAddress) throw new CalendarLinkRefused("invalid_address");
  url.username = "";
  url.password = "";
  url.hash = "";
  return url;
}

function linksOf(transaction: Transaction, { userId }: LinkOwner) {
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

function nameOf(source: CalendarLinkSource, text: string) {
  try {
    return (source.nameIn(text) ?? "")
      .replace(/[\p{Cc}\s]+/gu, " ")
      .trim()
      .slice(0, longestName);
  } catch (error) {
    if (error instanceof NotACalendar) throw new CalendarLinkRefused("not_a_calendar");
    throw error;
  }
}

async function stored(transaction: Transaction, link: typeof calendarLinks.$inferInsert) {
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
  const url = urlToStore(given);
  const address = url.href;
  await asMemberUser(database, owner.userId, (transaction) => refuseWithoutRoomFor(transaction, owner, address));
  const name = nameOf(source, textIn(await source.read(address))) || url.host;
  return asMemberUser(database, owner.userId, async (transaction) => {
    await lockAccount(transaction, owner.userId);
    await refuseWithoutRoomFor(transaction, owner, address);
    return shown(await stored(transaction, { userId: owner.userId, address, name }));
  });
}

export async function listCalendarLinks(database: Database, owner: LinkOwner): Promise<CalendarLink[]> {
  return (await asMemberUser(database, owner.userId, (transaction) => linksOf(transaction, owner))).map(shown);
}

export async function removeCalendarLink(database: Database, owner: LinkOwner, id: string): Promise<void> {
  if (!isUuid(id)) throw new CalendarLinkNotFound();
  await asMemberUser(database, owner.userId, async (transaction) => {
    const removed = await transaction
      .delete(calendarLinks)
      .where(and(eq(calendarLinks.userId, owner.userId), eq(calendarLinks.id, id)))
      .returning({ id: calendarLinks.id });
    if (removed.length === 0) throw new CalendarLinkNotFound();
  });
}

export async function forgetCalendarLinksOf(transaction: Transaction, userId: string) {
  await transaction.delete(calendarLinks).where(eq(calendarLinks.userId, userId));
}
