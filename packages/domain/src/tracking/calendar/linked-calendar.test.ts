import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../../test/identity";
import { createIdentity } from "../../identity/identity";
import type { CalendarLinkReading } from "./calendar-link";
import { addCalendarLink, type CalendarLinkSource } from "./calendar-links";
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

it("the links of a user are read side by side: no link waits for the answer of another", async () => {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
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
