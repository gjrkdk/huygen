import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, afterEach, beforeEach, describe, expect, inject, it, vi } from "vitest";
import { testIdentityOptions } from "../../../test/identity";
import { createIdentity, type Actor } from "../../identity/identity";
import { CalendarUnavailable } from "./calendar";
import type { CalendarLinkReading } from "./calendar-link";
import { addCalendarLink, listCalendarLinks, type CalendarLinkSource } from "./calendar-links";
import { keptCalendarLinks } from "./kept-calendar-links";
import { linkedCalendar } from "./linked-calendar";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const calendar: CalendarLinkReading = { outcome: "calendar", text: "" };
const day = { from: new Date("2026-12-18T00:00:00Z"), to: new Date("2026-12-19T00:00:00Z") };

function sourceThatReads(read: CalendarLinkSource["read"]): CalendarLinkSource {
  return { read, nameIn: () => "Work", feedIn: () => ({ name: "Work", events: [] }) };
}

async function user(): Promise<Actor> {
  return (await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })).actor;
}

it("the links of a user are read side by side: no link waits for the answer of another", async () => {
  const actor = await user();
  const addresses = ["https://calendar.example/private.ics", "https://calendar.example/work.ics"];
  for (const address of addresses) await addCalendarLink(database, actor, sourceThatReads(async () => calendar), address);
  const asked: string[] = [];
  let answerAll = () => {};
  const everyLinkAsked = new Promise<void>((resolve) => (answerAll = resolve));
  const waitsForTheOther = sourceThatReads(async (address) => {
    asked.push(address);
    if (asked.length === addresses.length) answerAll();
    await everyLinkAsked;
    return calendar;
  });

  expect(await linkedCalendar(database, waitsForTheOther, keptCalendarLinks()).eventsOf(actor.userId, day)).toEqual([]);

  expect(asked.sort()).toEqual(addresses);
});

describe("since when a calendar link stopped working", () => {
  const firstStop = new Date("2026-12-18T09:00:00Z");
  const laterStop = new Date("2026-12-19T09:00:00Z");
  const stopped: CalendarLinkReading = { outcome: "stopped_working" };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: firstStop });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function linkOf(actor: Actor) {
    const readings: Record<string, CalendarLinkReading> = { work: calendar };
    const source = sourceThatReads(async (address) => readings[new URL(address).pathname.slice(1)]!);
    const events = linkedCalendar(database, source, keptCalendarLinks());
    await addCalendarLink(database, actor, source, "https://calendar.example/work");
    return {
      async readsAs(reading: CalendarLinkReading) {
        readings.work = reading;
        return events.eventsOf(actor.userId, day);
      },
      stoppedWorkingAt: async () => (await listCalendarLinks(database, actor)).map((link) => link.stoppedWorkingAt),
    };
  }

  it("is nothing for a link that was just added", async () => {
    expect(await (await linkOf(await user())).stoppedWorkingAt()).toEqual([null]);
  });

  it("is the first read that found it stopped, until a read succeeds", async () => {
    const link = await linkOf(await user());

    expect(await link.readsAs(stopped)).toEqual([]);
    expect(await link.stoppedWorkingAt()).toEqual([firstStop]);

    vi.setSystemTime(laterStop);
    await link.readsAs(stopped);
    expect(await link.stoppedWorkingAt()).toEqual([firstStop]);

    await link.readsAs(calendar);
    expect(await link.stoppedWorkingAt()).toEqual([null]);
  });

  it("is a new moment when the link stops again after it worked", async () => {
    const actor = await user();
    const link = await linkOf(actor);
    await link.readsAs(stopped);
    await link.readsAs(calendar);

    vi.setSystemTime(laterStop);
    await linkedCalendar(database, sourceThatReads(async () => stopped), keptCalendarLinks()).eventsOf(actor.userId, day);

    expect(await link.stoppedWorkingAt()).toEqual([laterStop]);
  });

  it("is known by the time the answer says that another link could not be reached", async () => {
    const actor = await user();
    const added = sourceThatReads(async () => calendar);
    await addCalendarLink(database, actor, added, "https://calendar.example/unreachable");
    await addCalendarLink(database, actor, added, "https://calendar.example/stopped");
    const source = sourceThatReads(async (address) => {
      if (address.endsWith("unreachable")) return { outcome: "unreachable", reason: "failed" };
      await new Promise((resolve) => setTimeout(resolve, 100));
      return stopped;
    });

    await expect(linkedCalendar(database, source, keptCalendarLinks()).eventsOf(actor.userId, day)).rejects.toThrow(CalendarUnavailable);

    expect((await listCalendarLinks(database, actor)).map(({ stoppedWorkingAt }) => stoppedWorkingAt)).toEqual([null, firstStop]);
  });

  it("does not change when the calendar cannot be reached", async () => {
    const link = await linkOf(await user());
    const unreachable: CalendarLinkReading = { outcome: "unreachable", reason: "failed" };

    await expect(link.readsAs(unreachable)).rejects.toThrow(CalendarUnavailable);
    expect(await link.stoppedWorkingAt()).toEqual([null]);

    await link.readsAs(stopped);
    await expect(link.readsAs(unreachable)).rejects.toThrow(CalendarUnavailable);
    expect(await link.stoppedWorkingAt()).toEqual([firstStop]);
  });
});
