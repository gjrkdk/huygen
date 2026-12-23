import { randomUUID } from "node:crypto";
import { asMemberUser, calendarLinks, closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { projectWithTask } from "../../../test/agent-sessions";
import { testIdentityOptions } from "../../../test/identity";
import { createIdentity, type Actor } from "../../identity/identity";
import { approveCalendarSuggestion, listCalendarSuggestions } from "./calendar-suggestions";
import { calendarEvent, fakeCalendar } from "./fake-calendar";
import type { CalendarLinkReading } from "./calendar-link";
import { addCalendarLink, CalendarLinkNotFound, CalendarLinkRefused, listCalendarLinks, removeCalendarLink, type CalendarLinkSource } from "./calendar-links";
import { keptCalendarLinks } from "./kept-calendar-links";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const address = "https://p01-caldav.icloud.com/published/2/secret-token-9xQz";

async function user(): Promise<Actor> {
  return (await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })).actor;
}

function fakeSource({ reading = { outcome: "calendar", text: "" }, name = "Work" }: { reading?: CalendarLinkReading; name?: string | null } = {}) {
  const asked: string[] = [];
  const source: CalendarLinkSource = {
    read: async (asking) => {
      asked.push(asking);
      return reading;
    },
    nameIn: () => name,
    feedIn: () => ({ name, events: [] }),
  };
  return { ...source, asked };
}

function storedAddressesOf({ userId }: Actor) {
  return asMemberUser(database, userId, async (transaction) => (await transaction.select().from(calendarLinks)).map((link) => link.address));
}

async function refusalOf(adding: Promise<unknown>) {
  const refusal = await adding.then(
    () => null,
    (error: unknown) => error,
  );
  if (!(refusal instanceof CalendarLinkRefused)) throw new Error(`Not refused as a calendar link: ${String(refusal)}`);
  return { reason: refusal.reason, message: refusal.fields.address };
}

describe("a calendar link", () => {
  it("is read once when it is added, and listed with its name, host and last characters, not its address", async () => {
    const ada = await user();
    const source = fakeSource();

    const link = await addCalendarLink(database, ada, source, address);

    expect(link).toEqual({ id: expect.any(String), name: "Work", host: "p01-caldav.icloud.com", lastCharacters: "9xQz", addedAt: expect.any(Date), stoppedWorkingAt: null });
    expect(source.asked).toEqual([address]);
    expect(await listCalendarLinks(database, ada)).toEqual([link]);
    expect(await storedAddressesOf(ada)).toEqual([address]);
  });

  it.each([
    ["webcal://calendar.example/work.ics", "https://calendar.example/work.ics"],
    ["  WEBCAL://Calendar.example/work.ics \n", "https://calendar.example/work.ics"],
    ["https://ada:password@calendar.example/work.ics#today", "https://calendar.example/work.ics"],
  ])("given as %j is stored as %s", async (given, stored) => {
    const ada = await user();

    await addCalendarLink(database, ada, fakeSource(), given);

    expect(await storedAddressesOf(ada)).toEqual([stored]);
  });

  it.each([null, "", " \u0000\n "])("has the host as its name when the calendar names itself %j", async (name) => {
    expect(await addCalendarLink(database, await user(), fakeSource({ name }), address)).toMatchObject({ name: "p01-caldav.icloud.com" });
  });

  it("keeps a name on one line and to 200 characters", async () => {
    const ada = await user();

    expect((await addCalendarLink(database, ada, fakeSource({ name: "Work\u0000\nand  more" }), address)).name).toBe("Work and more");
    expect((await addCalendarLink(database, ada, fakeSource({ name: "a".repeat(5000) }), `${address}2`)).name).toBe("a".repeat(200));
  });

  it.each<[CalendarLinkReading, string, RegExp]>([
    [{ outcome: "refused", reason: "invalid_address" }, "invalid_address", /not a link/],
    [{ outcome: "refused", reason: "not_https" }, "not_https", /https:\/\/ or webcal:\/\//],
    [{ outcome: "refused", reason: "not_public" }, "not_public", /private network/],
    [{ outcome: "refused", reason: "not_a_calendar" }, "not_a_calendar", /no calendar/],
    [{ outcome: "refused", reason: "too_large" }, "too_large", /too large/],
    [{ outcome: "unreachable", reason: "failed" }, "failed", /could not be reached/],
    [{ outcome: "unreachable", reason: "too_slow" }, "too_slow", /too long/],
    [{ outcome: "unreachable", reason: "too_many_redirects" }, "too_many_redirects", /too many/],
    [{ outcome: "stopped_working" }, "stopped_working", /shared/],
  ])("is refused with the reason and not stored after %j", async (reading, reason, message) => {
    const ada = await user();

    const refusal = await refusalOf(addCalendarLink(database, ada, fakeSource({ reading }), address));

    expect(refusal).toEqual({ reason, message: expect.stringMatching(message) });
    expect(refusal.message).not.toContain("secret-token");
    expect(await listCalendarLinks(database, ada)).toEqual([]);
  });

  it.each(["", "my calendar", `https://calendar.example/${"a".repeat(2048)}`])("is refused without asking anyone when it is no address: %#", async (given) => {
    const source = fakeSource();

    expect(await refusalOf(addCalendarLink(database, await user(), source, given))).toMatchObject({ reason: "invalid_address" });
    expect(source.asked).toEqual([]);
  });

  it("is refused when the user added its address before, however it is written, and allowed for someone else", async () => {
    const [ada, grace] = [await user(), await user()];
    await addCalendarLink(database, ada, fakeSource(), address);
    const source = fakeSource();

    expect(await refusalOf(addCalendarLink(database, ada, source, address.replace("https", "webcal")))).toEqual({
      reason: "already_added",
      message: "You added this link before.",
    });
    expect(source.asked).toEqual([]);
    await addCalendarLink(database, grace, fakeSource(), address);
  });

  it("is refused above 5 links, until one is removed", async () => {
    const ada = await user();
    for (const number of [1, 2, 3, 4, 5]) await addCalendarLink(database, ada, fakeSource(), `${address}${number}`);
    const source = fakeSource();

    expect(await refusalOf(addCalendarLink(database, ada, source, address))).toEqual({
      reason: "too_many_links",
      message: "You have 5 calendar links, the most Huygen keeps. Remove one first.",
    });
    expect(source.asked).toEqual([]);

    await removeCalendarLink(database, ada, keptCalendarLinks(), (await listCalendarLinks(database, ada))[0]!.id);
    await addCalendarLink(database, ada, source, address);
    expect((await listCalendarLinks(database, ada)).map(({ lastCharacters }) => lastCharacters)).toEqual(["xQz2", "xQz3", "xQz4", "xQz5", "9xQz"]);
  });

  it("stays within 5 links and one of each when many are added at once", async () => {
    const ada = await user();
    const adding = [1, 1, 2, 3, 4, 5, 6, 7].map((number) => addCalendarLink(database, ada, fakeSource(), `${address}${number}`));

    await Promise.allSettled(adding);

    const stored = await storedAddressesOf(ada);
    expect(stored).toHaveLength(5);
    expect(new Set(stored).size).toBe(5);
  });

  it("belongs to its user only", async () => {
    const [ada, grace] = [await user(), await user()];
    const link = await addCalendarLink(database, ada, fakeSource(), address);
    const asOwnerOfTheSameWorkspace: Actor = { ...grace, workspaceId: ada.workspaceId };
    const adaElsewhere: Actor = { ...ada, workspaceId: grace.workspaceId };

    for (const other of [grace, asOwnerOfTheSameWorkspace]) {
      expect(await listCalendarLinks(database, other)).toEqual([]);
      await expect(removeCalendarLink(database, other, keptCalendarLinks(), link.id)).rejects.toThrow(CalendarLinkNotFound);
      expect(await storedAddressesOf(other)).toEqual([]);
    }
    expect(await database.select().from(calendarLinks)).toEqual([]);
    expect(await listCalendarLinks(database, adaElsewhere)).toEqual([link]);
  });

  it("is deleted when it is removed, and not found after that or by an id that is no id", async () => {
    const ada = await user();
    const { id } = await addCalendarLink(database, ada, fakeSource(), address);

    await removeCalendarLink(database, ada, keptCalendarLinks(), id);

    expect(await storedAddressesOf(ada)).toEqual([]);
    await expect(removeCalendarLink(database, ada, keptCalendarLinks(), id)).rejects.toThrow(CalendarLinkNotFound);
    await expect(removeCalendarLink(database, ada, keptCalendarLinks(), "work")).rejects.toThrow(CalendarLinkNotFound);
  });

  it("leaves the decisions about events and the remembered projects when it is removed", async () => {
    const ada = await user();
    const calendar = fakeCalendar();
    const day = { date: "2026-12-18", timeZone: "Europe/Amsterdam" };
    calendar.connect(ada.userId, [
      calendarEvent({ id: "first", seriesId: "weekly", startsAt: "2026-12-17T10:00:00Z", endsAt: "2026-12-17T11:00:00Z" }),
      calendarEvent({ id: "second", seriesId: "weekly", startsAt: "2026-12-18T10:00:00Z", endsAt: "2026-12-18T11:00:00Z" }),
    ]);
    const destination = await projectWithTask(database, ada);
    const { id } = await addCalendarLink(database, ada, fakeSource(), address);
    await approveCalendarSuggestion(database, ada, calendar, { ...day, eventId: "first", ...destination });

    await removeCalendarLink(database, ada, keptCalendarLinks(), id);

    expect(await listCalendarSuggestions(database, ada, calendar, day)).toEqual([expect.objectContaining({ eventId: "second", ...destination })]);
  });

  it("does not give its address in the error when the database cannot store it", async () => {
    await database.$client.begin(async (sql) => {
      await sql`set local role none`;
      await sql`alter table calendar_links add constraint refuses_one_address check (address not like '%unstorable%')`;
    });

    const problem = await addCalendarLink(database, await user(), fakeSource(), `${address}-unstorable`).catch((error: unknown) => error);

    expect(problem).toBeInstanceOf(Error);
    expect(problem).not.toBeInstanceOf(CalendarLinkRefused);
    const { message, stack, cause } = problem as Error;
    expect(`${message} ${stack} ${JSON.stringify(cause)}`).not.toContain("secret-token");
  });
});
