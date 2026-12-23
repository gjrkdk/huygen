import { calendarEvent, fakeCalendar } from "@huygen/domain";
import { describe, expect, it } from "vitest";
import { createApi } from "../src/index";
import { readOnlyRefusal } from "../src/mcp";
import { post, sharedDatabaseOptions, signUp } from "./api";
import { connect } from "./mcp-client";

const calendar = fakeCalendar();
const withCalendar = createApi({ ...sharedDatabaseOptions, calendar });

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };
const day = { date: "2026-12-18", timeZone: "Europe/Amsterdam" };

async function projectFor(cookie: string) {
  const client = (await (await post("/v1/clients", acme, cookie)).json()) as { id: string };
  const project = await post("/v1/projects", { clientId: client.id, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" } }, cookie);
  return (await project.json()) as { id: string };
}

async function connectedWithEvents(access: "full" | "read_only" = "full") {
  const { cookie, session } = await signUp();
  const project = await projectFor(cookie);
  const workshop = calendarEvent({ title: "Acme workshop", startsAt: "2026-12-18T13:00:00Z", endsAt: "2026-12-18T14:30:00Z" });
  const standup = calendarEvent({ title: "Standup", startsAt: "2026-12-18T08:00:00Z", endsAt: "2026-12-18T08:15:00Z" });
  calendar.connect(session.user.id, [workshop, standup]);
  const { client } = await connect(cookie, access, withCalendar);
  return { client, project, workshop, standup };
}

function titlesOf(structured: unknown) {
  return (structured as { suggestions: { title: string }[] }).suggestions.map(({ title }) => title);
}

describe("list_calendar_suggestions", () => {
  it("lists the user's suggestions of a day and the 7 days before it, earliest first", async () => {
    const { client, standup, workshop } = await connectedWithEvents();

    const result = await client.callTool({ name: "list_calendar_suggestions", arguments: day });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({
      suggestions: [
        { eventId: standup.id, calendar: "google", calendarName: null, title: "Standup", date: "2026-12-18", start: "09:00", end: "09:15", minutes: 15, startsAt: "2026-12-18T08:00:00.000Z", endsAt: "2026-12-18T08:15:00.000Z", projectId: null, taskId: null },
        expect.objectContaining({ title: "Acme workshop", start: "14:00", end: "15:30" }),
      ],
    });
    expect(result.content).toEqual([
      {
        type: "text",
        text: `2 calendar suggestions from 11 Dec 2026 to 18 Dec 2026:\n18 Dec 2026, 09:00 to 09:15, Standup (Google event ${standup.id})\n18 Dec 2026, 14:00 to 15:30, Acme workshop (Google event ${workshop.id})`,
      },
    ]);
    await client.close();
  });

  it("is free with read only access", async () => {
    const { client } = await connectedWithEvents("read_only");

    const result = await client.callTool({ name: "list_calendar_suggestions", arguments: day });

    expect(result.isError).toBeFalsy();
    expect(titlesOf(result.structuredContent)).toEqual(["Standup", "Acme workshop"]);
    await client.close();
  });

  it("says so when there are no suggestions", async () => {
    const { cookie, session } = await signUp();
    calendar.connect(session.user.id, []);
    const { client } = await connect(cookie, "full", withCalendar);

    const result = await client.callTool({ name: "list_calendar_suggestions", arguments: day });

    expect(result.content).toEqual([{ type: "text", text: "There are no calendar suggestions from 11 Dec 2026 to 18 Dec 2026." }]);
    await client.close();
  });
});

describe("approve_calendar_suggestion", () => {
  it("turns a suggestion as it is into an hour with source calendar on the project given", async () => {
    const { client, project, workshop } = await connectedWithEvents();

    const result = await client.callTool({ name: "approve_calendar_suggestion", arguments: { ...day, eventId: workshop.id, projectId: project.id } });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ note: "Acme workshop", durationMinutes: 90, startsAt: "2026-12-18T13:00:00.000Z", source: "calendar" });
    expect(result.content).toEqual([{ type: "text", text: "Approved the suggestion: logged 1:30 on Website (Acme) on 18 Dec 2026." }]);
    const left = await client.callTool({ name: "list_calendar_suggestions", arguments: day });
    expect(titlesOf(left.structuredContent)).toEqual(["Standup"]);
    await client.close();
  });

  it("takes other times and another note", async () => {
    const { client, project, workshop } = await connectedWithEvents();

    const result = await client.callTool({
      name: "approve_calendar_suggestion",
      arguments: { ...day, eventId: workshop.id, projectId: project.id, start: "14:15", end: "16:00", note: "Workshop and follow up" },
    });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ note: "Workshop and follow up", durationMinutes: 105, startsAt: "2026-12-18T13:15:00.000Z", source: "calendar" });
    await client.close();
  });

  it("gives the message of the use case when the hour cannot be added, and keeps the suggestion", async () => {
    const { client, project, workshop } = await connectedWithEvents();

    const result = await client.callTool({
      name: "approve_calendar_suggestion",
      arguments: { ...day, eventId: workshop.id, projectId: project.id, start: "15:00", end: "14:00" },
    });

    expect(result).toMatchObject({ isError: true, content: [{ type: "text", text: "The end must be later than the start." }] });
    const left = await client.callTool({ name: "list_calendar_suggestions", arguments: day });
    expect(titlesOf(left.structuredContent)).toEqual(["Standup", "Acme workshop"]);
    await client.close();
  });

  it("is refused with read only access", async () => {
    const { client, project, workshop } = await connectedWithEvents("read_only");

    const result = await client.callTool({ name: "approve_calendar_suggestion", arguments: { ...day, eventId: workshop.id, projectId: project.id } });

    expect(result).toMatchObject({ isError: true, content: [{ type: "text", text: readOnlyRefusal("approve_calendar_suggestion") }] });
    await client.close();
  });
});

describe("ignore_calendar_suggestion", () => {
  it("keeps the event from being suggested again, and answers that it is gone the second time", async () => {
    const { client, standup } = await connectedWithEvents();

    const result = await client.callTool({ name: "ignore_calendar_suggestion", arguments: { ...day, eventId: standup.id } });
    const again = await client.callTool({ name: "ignore_calendar_suggestion", arguments: { ...day, eventId: standup.id } });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({ eventId: standup.id });
    expect(result.content).toEqual([{ type: "text", text: "Ignored the suggestion; it is not suggested again." }]);
    const left = await client.callTool({ name: "list_calendar_suggestions", arguments: day });
    expect(titlesOf(left.structuredContent)).toEqual(["Acme workshop"]);
    expect(again).toMatchObject({
      isError: true,
      content: [{ type: "text", text: "This event is no longer a suggestion. It may have changed in your calendar, or it was approved or ignored already." }],
    });
    await client.close();
  });

  it("is refused with read only access", async () => {
    const { client, standup } = await connectedWithEvents("read_only");

    const result = await client.callTool({ name: "ignore_calendar_suggestion", arguments: { ...day, eventId: standup.id } });

    expect(result).toMatchObject({ isError: true, content: [{ type: "text", text: readOnlyRefusal("ignore_calendar_suggestion") }] });
    await client.close();
  });
});

describe("the calendar tools without a connected calendar", () => {
  it("answer that no calendar is connected", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const { client } = await connect(cookie);
    const noCalendar = [{ type: "text", text: "No calendar is connected. Connect your calendar from your profile." }];

    const listed = await client.callTool({ name: "list_calendar_suggestions", arguments: day });
    const approved = await client.callTool({ name: "approve_calendar_suggestion", arguments: { ...day, eventId: "event", projectId: project.id } });
    const ignored = await client.callTool({ name: "ignore_calendar_suggestion", arguments: { ...day, eventId: "event" } });

    expect(listed).toMatchObject({ isError: true, content: noCalendar });
    expect(approved).toMatchObject({ isError: true, content: noCalendar });
    expect(ignored).toMatchObject({ isError: true, content: noCalendar });
    await client.close();
  });
});
