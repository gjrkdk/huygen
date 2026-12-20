import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, enterMemberUser, inWorkspace, sql } from "@huygen/db";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { sessionHeaders, testIdentityOptions } from "../../../test/identity";
import { invalidFieldsOf } from "../../../test/invalid-input";
import { createIdentity, type Actor } from "../../identity/identity";
import { addClient } from "../add-client";
import { addProject } from "../add-project";
import type { Project } from "../project";
import { approveAllCalendarSuggestions, approveCalendarSuggestion, CalendarSuggestionNotFound, ignoreCalendarSuggestion, listCalendarSuggestions } from "./calendar-suggestions";
import { listTimeEntries } from "../list-time-entries";
import { calendarEvent, fakeCalendar } from "./fake-calendar";
import { combinedCalendar, NoCalendarConnected } from "./calendar";
import { addTimeEntry } from "../add-time-entry";
import { startTimer } from "../start-timer";
import { stopTimer } from "../stop-timer";
import { colleagueOf } from "../../../test/members";
import { addProjectRate } from "../add-project-rate";
import { addTask } from "../add-task";
import { archiveTask } from "../archive-task";
import { deleteTask } from "../delete-task";
import { deleteTimeEntry } from "../delete-time-entry";
import { changeProjectTasks } from "../change-project-tasks";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const address = { street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };
const amsterdam = "Europe/Amsterdam";

function signUp() {
  return identity
    .signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })
    .then(({ actor }) => actor);
}

async function projectOf(actor: Actor) {
  const client = await addClient(database, actor, { name: "Acme", ...address });
  return addProject(database, actor, { clientId: client.id, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" }, startsOn: "2026-12-01" });
}

const calendar = fakeCalendar();

let ours: Actor;
let website: Project;

beforeAll(async () => {
  ours = await signUp();
  website = await projectOf(ours);
});

function titlesOf(suggestions: { title: string }[]) {
  return suggestions.map(({ title }) => title);
}

function destinationsOf(suggestions: { title: string; projectId: string | null }[]) {
  return suggestions.map(({ title, projectId }) => [title, projectId]);
}

describe("calendar suggestions", () => {
  it("cover the day asked and the 7 days before it in the user's time zone, earliest first", async () => {
    const actor = await signUp();
    calendar.connect(actor.userId, [
      calendarEvent({ title: "Too early", startsAt: "2026-12-10T22:30:00Z", endsAt: "2026-12-10T23:30:00Z" }),
      calendarEvent({ title: "First day", startsAt: "2026-12-10T23:30:00Z", endsAt: "2026-12-11T00:30:00Z" }),
      calendarEvent({ title: "Standup", startsAt: "2026-12-18T08:00:00Z", endsAt: "2026-12-18T08:15:00Z" }),
      calendarEvent({ title: "Late on the day", startsAt: "2026-12-18T22:30:00Z", endsAt: "2026-12-18T23:15:00Z" }),
      calendarEvent({ title: "Too late", startsAt: "2026-12-18T23:00:00Z", endsAt: "2026-12-18T23:30:00Z" }),
    ]);

    const suggestions = await listCalendarSuggestions(database, actor, calendar, { date: "2026-12-18", timeZone: amsterdam });

    expect(suggestions).toEqual([
      expect.objectContaining({ title: "First day", date: "2026-12-11", start: "00:30", end: "01:30", minutes: 60 }),
      expect.objectContaining({ title: "Standup", date: "2026-12-18", start: "09:00", end: "09:15", minutes: 15 }),
      expect.objectContaining({ title: "Late on the day", date: "2026-12-18", start: "23:30", end: "00:15", minutes: 45 }),
    ]);
    expect(suggestions[1]).toMatchObject({ startsAt: "2026-12-18T08:00:00.000Z", endsAt: "2026-12-18T08:15:00.000Z" });
  });

  it("leave out all day, declined and free events, and events that overlap an hour with a start and an end", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    await startTimer(database, actor, { projectId: project.id, date: "2026-12-18" }, new Date("2026-12-18T10:00:00Z"));
    await stopTimer(database, actor, new Date("2026-12-18T11:00:00Z"));
    await addTimeEntry(database, actor, { projectId: project.id, date: "2026-12-18", start: "14:00", end: "15:00" });
    await startTimer(database, actor, { projectId: project.id, date: "2026-12-18" }, new Date("2026-12-18T16:00:00Z"));
    calendar.connect(actor.userId, [
      calendarEvent({ title: "Holiday", allDay: true, startsAt: "2026-12-17T23:00:00Z", endsAt: "2026-12-18T23:00:00Z" }),
      calendarEvent({ title: "Declined", declined: true, startsAt: "2026-12-18T08:00:00Z", endsAt: "2026-12-18T09:00:00Z" }),
      calendarEvent({ title: "Free", free: true, startsAt: "2026-12-18T08:00:00Z", endsAt: "2026-12-18T09:00:00Z" }),
      calendarEvent({ title: "During the timer", startsAt: "2026-12-18T10:30:00Z", endsAt: "2026-12-18T11:30:00Z" }),
      calendarEvent({ title: "Right after the timer", startsAt: "2026-12-18T11:00:00Z", endsAt: "2026-12-18T12:00:00Z" }),
      calendarEvent({ title: "Beside an hour without times", startsAt: "2026-12-18T13:00:00Z", endsAt: "2026-12-18T14:00:00Z" }),
      calendarEvent({ title: "While a timer runs", startsAt: "2026-12-18T16:30:00Z", endsAt: "2026-12-18T17:00:00Z" }),
      calendarEvent({ title: "Three days", startsAt: "2026-12-15T08:00:00Z", endsAt: "2026-12-18T08:00:00Z" }),
    ]);

    const suggestions = await listCalendarSuggestions(database, actor, calendar, { date: "2026-12-18", timeZone: amsterdam });

    expect(titlesOf(suggestions)).toEqual(["Right after the timer", "Beside an hour without times", "While a timer runs"]);
  });

  it("leave out only events that overlap the user's own hours", async () => {
    const colleague = await colleagueOf(database, identity, ours);
    await startTimer(database, ours, { projectId: website.id, date: "2026-12-18" }, new Date("2026-12-18T10:00:00Z"));
    await stopTimer(database, ours, new Date("2026-12-18T11:00:00Z"));
    calendar.connect(colleague.userId, [calendarEvent({ title: "Workshop", startsAt: "2026-12-18T10:00:00Z", endsAt: "2026-12-18T11:00:00Z" })]);

    const suggestions = await listCalendarSuggestions(database, colleague, calendar, { date: "2026-12-18", timeZone: amsterdam });

    expect(titlesOf(suggestions)).toEqual(["Workshop"]);
  });

  it("need a calendar date and a time zone", async () => {
    calendar.connect(ours.userId, []);

    expect(await invalidFieldsOf(listCalendarSuggestions(database, ours, calendar, { date: "18-12-2026", timeZone: "Mars/Olympus" }))).toEqual({
      date: "Give a date such as 2026-12-18.",
      timeZone: "Give a time zone such as Europe/Amsterdam.",
    });
  });

  it("are refused without a connected calendar", async () => {
    const actor = await signUp();

    await expect(listCalendarSuggestions(database, actor, calendar, { date: "2026-12-18", timeZone: amsterdam })).rejects.toThrow(NoCalendarConnected);
  });
});

describe("approving a calendar suggestion", () => {
  const day = { date: "2026-12-18", timeZone: amsterdam };

  it("adds an hour with source calendar, the event title as note and the event's times, on the project chosen", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const workshop = calendarEvent({ title: "Acme workshop", startsAt: "2026-12-18T13:00:00Z", endsAt: "2026-12-18T14:30:00Z" });
    calendar.connect(actor.userId, [workshop]);

    const entry = await approveCalendarSuggestion(database, actor, calendar, { ...day, eventId: workshop.id, projectId: project.id });

    expect(entry).toMatchObject({
      date: "2026-12-18",
      durationMinutes: 90,
      startsAt: "2026-12-18T13:00:00.000Z",
      note: "Acme workshop",
      source: "calendar",
      sourceApp: null,
      project: { id: project.id },
      hourlyRate: { amount: 9550, currency: "EUR" },
    });
    expect((await listTimeEntries(database, actor))[0]!.entries).toEqual([entry]);
    expect(await listCalendarSuggestions(database, actor, calendar, day)).toEqual([]);
  });

  it("takes other times and another note when they are given, on the event's day in the user's time zone", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const workshop = calendarEvent({ title: "Acme workshop", startsAt: "2026-12-18T13:00:00Z", endsAt: "2026-12-18T14:30:00Z" });
    const standup = calendarEvent({ title: "Standup", startsAt: "2026-12-18T08:00:00Z", endsAt: "2026-12-18T08:15:00Z" });
    calendar.connect(actor.userId, [workshop, standup]);

    const changed = await approveCalendarSuggestion(database, actor, calendar, {
      ...day,
      eventId: workshop.id,
      projectId: project.id,
      start: "14:15",
      end: "16:00",
      note: "Workshop and follow up",
    });
    const withoutNote = await approveCalendarSuggestion(database, actor, calendar, { ...day, eventId: standup.id, projectId: project.id, note: null });

    expect(changed).toMatchObject({
      date: "2026-12-18",
      durationMinutes: 105,
      startsAt: "2026-12-18T13:15:00.000Z",
      note: "Workshop and follow up",
      source: "calendar",
    });
    expect(withoutNote).toMatchObject({ durationMinutes: 15, note: null, startsAt: "2026-12-18T08:00:00.000Z" });
  });

  it("reads other times with spaces around them as any hour does", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const workshop = calendarEvent({ startsAt: "2026-12-18T13:00:00Z", endsAt: "2026-12-18T14:30:00Z" });
    calendar.connect(actor.userId, [workshop]);

    const entry = await approveCalendarSuggestion(database, actor, calendar, { ...day, eventId: workshop.id, projectId: project.id, start: " 14:15", end: "16:00 " });

    expect(entry).toMatchObject({ durationMinutes: 105, startsAt: "2026-12-18T13:15:00.000Z" });
  });

  it("refuses times that are not a start and an end of the day, and keeps the suggestion", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const workshop = calendarEvent({ startsAt: "2026-12-18T13:00:00Z", endsAt: "2026-12-18T14:30:00Z" });
    calendar.connect(actor.userId, [workshop]);
    const approval = { ...day, eventId: workshop.id, projectId: project.id };

    expect(await invalidFieldsOf(approveCalendarSuggestion(database, actor, calendar, { ...approval, start: "15:00", end: "14:00" }))).toEqual({
      end: "The end must be later than the start.",
    });
    expect(await invalidFieldsOf(approveCalendarSuggestion(database, actor, calendar, { ...approval, start: "15:00" }))).toEqual({
      end: "Enter a start and an end such as 09:00 and 10:30.",
    });
    expect(titlesOf(await listCalendarSuggestions(database, actor, calendar, day))).toEqual(["Meeting"]);
  });

  it("needs a project, and keeps the suggestion when the hour cannot be added", async () => {
    const actor = await signUp();
    const workshop = calendarEvent({ startsAt: "2026-12-18T13:00:00Z", endsAt: "2026-12-18T14:30:00Z" });
    calendar.connect(actor.userId, [workshop]);

    expect(await invalidFieldsOf(approveCalendarSuggestion(database, actor, calendar, { ...day, eventId: workshop.id, projectId: "" }))).toEqual({
      projectId: "A time entry needs a project.",
    });
    expect(titlesOf(await listCalendarSuggestions(database, actor, calendar, day))).toEqual(["Meeting"]);
  });

  it("follows the rules of adding an hour: the rate of the event's date, and only an available task", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    await addProjectRate(database, actor, project.id, { hourlyRate: { amount: 12000, currency: "EUR" }, startsOn: "2026-12-15" });
    const meetings = await addTask(database, actor, { name: "Meetings", billable: true });
    await changeProjectTasks(database, actor, project.id, [meetings.id]);
    await archiveTask(database, actor, meetings.id);
    const [before, after] = [
      calendarEvent({ startsAt: "2026-12-11T09:00:00Z", endsAt: "2026-12-11T10:00:00Z" }),
      calendarEvent({ startsAt: "2026-12-18T09:00:00Z", endsAt: "2026-12-18T10:00:00Z" }),
    ];
    calendar.connect(actor.userId, [before, after]);

    const earlier = await approveCalendarSuggestion(database, actor, calendar, { ...day, eventId: before.id, projectId: project.id });
    const later = await approveCalendarSuggestion(database, actor, calendar, { ...day, eventId: after.id, projectId: project.id });

    expect([earlier.hourlyRate, later.hourlyRate]).toEqual([
      { amount: 9550, currency: "EUR" },
      { amount: 12000, currency: "EUR" },
    ]);
    const third = calendarEvent({ startsAt: "2026-12-18T12:00:00Z", endsAt: "2026-12-18T13:00:00Z" });
    calendar.connect(actor.userId, [third]);
    expect(
      await invalidFieldsOf(approveCalendarSuggestion(database, actor, calendar, { ...day, eventId: third.id, projectId: project.id, taskId: meetings.id })),
    ).toEqual({ taskId: "This task is archived and can no longer be chosen." });
  });

  it("is refused for an event that is not a suggestion of that day", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const declined = calendarEvent({ declined: true, startsAt: "2026-12-18T13:00:00Z", endsAt: "2026-12-18T14:30:00Z" });
    calendar.connect(actor.userId, [declined]);

    await expect(approveCalendarSuggestion(database, actor, calendar, { ...day, eventId: declined.id, projectId: project.id })).rejects.toThrow(
      CalendarSuggestionNotFound,
    );
    await expect(approveCalendarSuggestion(database, actor, calendar, { ...day, eventId: "unknown", projectId: project.id })).rejects.toThrow(
      CalendarSuggestionNotFound,
    );
  });

  it("happens once, even when asked twice at the same moment", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const workshop = calendarEvent({ startsAt: "2026-12-18T13:00:00Z", endsAt: "2026-12-18T14:30:00Z" });
    calendar.connect(actor.userId, [workshop]);
    const approval = { ...day, eventId: workshop.id, projectId: project.id };

    const outcomes = await Promise.allSettled([
      approveCalendarSuggestion(database, actor, calendar, approval),
      approveCalendarSuggestion(database, actor, calendar, approval),
    ]);

    expect(outcomes.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await listTimeEntries(database, actor))[0]!.entries).toHaveLength(1);
  });
});

describe("ignoring a calendar suggestion", () => {
  const day = { date: "2026-12-18", timeZone: amsterdam };

  it("adds no hour and keeps the event from being suggested again", async () => {
    const actor = await signUp();
    const [standup, workshop] = [
      calendarEvent({ title: "Standup", startsAt: "2026-12-18T08:00:00Z", endsAt: "2026-12-18T08:15:00Z" }),
      calendarEvent({ title: "Workshop", startsAt: "2026-12-18T13:00:00Z", endsAt: "2026-12-18T14:30:00Z" }),
    ];
    calendar.connect(actor.userId, [standup, workshop]);

    await ignoreCalendarSuggestion(database, actor, calendar, { ...day, eventId: standup.id });

    expect(titlesOf(await listCalendarSuggestions(database, actor, calendar, day))).toEqual(["Workshop"]);
    expect(await listTimeEntries(database, actor)).toEqual([]);
  });

  it("is refused for an event that is not a suggestion of that day", async () => {
    const actor = await signUp();
    calendar.connect(actor.userId, []);

    await expect(ignoreCalendarSuggestion(database, actor, calendar, { ...day, eventId: "unknown" })).rejects.toThrow(CalendarSuggestionNotFound);
  });
});

describe("a user with both a Google and a Microsoft calendar", () => {
  const day = { date: "2026-12-18", timeZone: amsterdam };
  const google = fakeCalendar("google");
  const microsoft = fakeCalendar("microsoft");
  const both = combinedCalendar([google, microsoft]);

  it("sees suggestions from both, earliest first, each with the calendar it comes from", async () => {
    const actor = await signUp();
    google.connect(actor.userId, [calendarEvent({ title: "Workshop", startsAt: "2026-12-18T13:00:00Z", endsAt: "2026-12-18T14:30:00Z" })]);
    microsoft.connect(actor.userId, [
      calendarEvent({ title: "Standup", startsAt: "2026-12-18T08:00:00Z", endsAt: "2026-12-18T08:15:00Z" }),
      calendarEvent({ title: "Day off", allDay: true, startsAt: "2026-12-17T00:00:00Z", endsAt: "2026-12-18T00:00:00Z" }),
    ]);

    const suggestions = await listCalendarSuggestions(database, actor, both, day);

    expect(suggestions).toEqual([
      expect.objectContaining({ title: "Standup", calendar: "microsoft", start: "09:00", end: "09:15" }),
      expect.objectContaining({ title: "Workshop", calendar: "google", start: "14:00", end: "15:30" }),
    ]);
  });

  it("approves and ignores a suggestion of either calendar", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const standup = calendarEvent({ title: "Standup", startsAt: "2026-12-18T08:00:00Z", endsAt: "2026-12-18T08:15:00Z" });
    const workshop = calendarEvent({ title: "Workshop", startsAt: "2026-12-18T13:00:00Z", endsAt: "2026-12-18T14:30:00Z" });
    const review = calendarEvent({ title: "Review", startsAt: "2026-12-18T15:00:00Z", endsAt: "2026-12-18T16:00:00Z" });
    google.connect(actor.userId, [workshop]);
    microsoft.connect(actor.userId, [standup, review]);

    await approveCalendarSuggestion(database, actor, both, { ...day, eventId: standup.id, projectId: project.id });
    await ignoreCalendarSuggestion(database, actor, both, { ...day, eventId: workshop.id });

    expect(titlesOf(await listCalendarSuggestions(database, actor, both, day))).toEqual(["Review"]);
    expect((await listTimeEntries(database, actor)).flatMap(({ entries }) => entries.map(({ note, source }) => ({ note, source })))).toEqual([
      { note: "Standup", source: "calendar" },
    ]);
  });

  it("keeps a decision to the calendar it was made in", async () => {
    const actor = await signUp();
    const id = randomUUID();
    google.connect(actor.userId, [calendarEvent({ id, title: "In Google", startsAt: "2026-12-18T08:00:00Z", endsAt: "2026-12-18T08:15:00Z" })]);
    microsoft.connect(actor.userId, []);
    await ignoreCalendarSuggestion(database, actor, both, { ...day, eventId: id });
    google.connect(actor.userId, []);
    microsoft.connect(actor.userId, [calendarEvent({ id, title: "In Microsoft", startsAt: "2026-12-18T09:00:00Z", endsAt: "2026-12-18T09:15:00Z" })]);

    expect(titlesOf(await listCalendarSuggestions(database, actor, both, day))).toEqual(["In Microsoft"]);
  });

  it("is suggested a title chosen in one calendar in the other, with the latest choice winning across both", async () => {
    const actor = await signUp();
    const [website, intranet] = [await projectOf(actor), await projectOf(actor)];
    const [inGoogle, inMicrosoft, laterInMicrosoft, inGoogleAgain] = [
      calendarEvent({ title: "Standup", startsAt: "2026-12-14T08:00:00Z", endsAt: "2026-12-14T08:15:00Z" }),
      calendarEvent({ title: "Standup", startsAt: "2026-12-15T08:00:00Z", endsAt: "2026-12-15T08:15:00Z" }),
      calendarEvent({ title: "Standup", startsAt: "2026-12-16T08:00:00Z", endsAt: "2026-12-16T08:15:00Z" }),
      calendarEvent({ title: "Standup", startsAt: "2026-12-18T08:00:00Z", endsAt: "2026-12-18T08:15:00Z" }),
    ];
    google.connect(actor.userId, [inGoogle, inGoogleAgain]);
    microsoft.connect(actor.userId, [inMicrosoft, laterInMicrosoft]);

    await approveCalendarSuggestion(database, actor, both, { ...day, eventId: inGoogle.id, projectId: website.id });

    expect(destinationsOf(await listCalendarSuggestions(database, actor, both, day))).toEqual([
      ["Standup", website.id],
      ["Standup", website.id],
      ["Standup", website.id],
    ]);

    await approveCalendarSuggestion(database, actor, both, { ...day, eventId: inMicrosoft.id, projectId: intranet.id });

    expect(destinationsOf(await listCalendarSuggestions(database, actor, both, day))).toEqual([
      ["Standup", intranet.id],
      ["Standup", intranet.id],
    ]);
  });

  it("keeps a recurring series to the calendar it comes from", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const inGoogle = calendarEvent({ seriesId: "weekly", title: "Acme weekly", startsAt: "2026-12-14T09:00:00Z", endsAt: "2026-12-14T10:00:00Z" });
    const [sameSeriesInGoogle, sameSeriesIdInMicrosoft] = [
      calendarEvent({ seriesId: "weekly", title: "Renamed", startsAt: "2026-12-18T09:00:00Z", endsAt: "2026-12-18T10:00:00Z" }),
      calendarEvent({ seriesId: "weekly", title: "Other weekly", startsAt: "2026-12-18T11:00:00Z", endsAt: "2026-12-18T12:00:00Z" }),
    ];
    google.connect(actor.userId, [inGoogle, sameSeriesInGoogle]);
    microsoft.connect(actor.userId, [sameSeriesIdInMicrosoft]);

    await approveCalendarSuggestion(database, actor, both, { ...day, eventId: inGoogle.id, projectId: project.id });

    expect(destinationsOf(await listCalendarSuggestions(database, actor, both, day))).toEqual([
      ["Renamed", project.id],
      ["Other weekly", null],
    ]);
  });

  it("still sees the suggestions of one when the other is not connected", async () => {
    const actor = await signUp();
    microsoft.connect(actor.userId, [calendarEvent({ title: "Standup", startsAt: "2026-12-18T08:00:00Z", endsAt: "2026-12-18T08:15:00Z" })]);

    expect(titlesOf(await listCalendarSuggestions(database, actor, both, day))).toEqual(["Standup"]);
  });

  it("is refused when neither is connected", async () => {
    const actor = await signUp();

    await expect(listCalendarSuggestions(database, actor, both, day)).rejects.toThrow(NoCalendarConnected);
  });
});

describe("a user in several workspaces", () => {
  const day = { date: "2026-12-18", timeZone: amsterdam };

  it("is not suggested an event again in any workspace once it was approved or ignored in one", async () => {
    const { actor, sessionCookies } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
    const project = await projectOf(actor);
    const other = await identity.createWorkspace(sessionHeaders(sessionCookies), { name: "Side business" });
    const [standup, workshop, lunch] = [
      calendarEvent({ title: "Standup", startsAt: "2026-12-18T08:00:00Z", endsAt: "2026-12-18T08:15:00Z" }),
      calendarEvent({ title: "Workshop", startsAt: "2026-12-18T13:00:00Z", endsAt: "2026-12-18T14:30:00Z" }),
      calendarEvent({ title: "Lunch with a client", startsAt: "2026-12-18T11:00:00Z", endsAt: "2026-12-18T12:00:00Z" }),
    ];
    calendar.connect(actor.userId, [standup, workshop, lunch]);

    await approveCalendarSuggestion(database, actor, calendar, { ...day, eventId: workshop.id, projectId: project.id });
    await ignoreCalendarSuggestion(database, actor, calendar, { ...day, eventId: standup.id });

    expect(other.workspaceId).not.toBe(actor.workspaceId);
    expect(titlesOf(await listCalendarSuggestions(database, other, calendar, day))).toEqual(["Lunch with a client"]);
  });
});

describe("the privacy of calendar suggestions", () => {
  const day = { date: "2026-12-18", timeZone: amsterdam };

  it("shows an owner only their own events, never a member's", async () => {
    const member = await colleagueOf(database, identity, ours);
    calendar.connect(ours.userId, [calendarEvent({ title: "Owner's meeting", startsAt: "2026-12-18T08:00:00Z", endsAt: "2026-12-18T09:00:00Z" })]);
    calendar.connect(member.userId, [calendarEvent({ title: "Member's meeting", startsAt: "2026-12-18T09:00:00Z", endsAt: "2026-12-18T10:00:00Z" })]);

    expect(titlesOf(await listCalendarSuggestions(database, ours, calendar, day))).toEqual(["Owner's meeting"]);
    expect(titlesOf(await listCalendarSuggestions(database, member, calendar, day))).toEqual(["Member's meeting"]);
  });

  it("stores no title, time or attendee of an event, only which events were decided", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const [standup, workshop] = [
      calendarEvent({ title: "A secret standup", startsAt: "2026-12-18T08:00:00Z", endsAt: "2026-12-18T08:15:00Z" }),
      calendarEvent({ title: "A secret workshop", startsAt: "2026-12-18T13:00:00Z", endsAt: "2026-12-18T14:30:00Z" }),
    ];
    calendar.connect(actor.userId, [standup, workshop]);

    await listCalendarSuggestions(database, actor, calendar, day);
    await approveCalendarSuggestion(database, actor, calendar, { ...day, eventId: workshop.id, projectId: project.id });
    await ignoreCalendarSuggestion(database, actor, calendar, { ...day, eventId: standup.id });

    const stored = await inWorkspace(database, actor.workspaceId, async (transaction) => {
      await enterMemberUser(transaction, actor.userId);
      return transaction.execute(sql`
        select to_jsonb(d) as row from calendar_decisions d
        union all select to_jsonb(a) from audit_records a`);
    });
    const dump = JSON.stringify(stored);
    const seenByOthers = await inWorkspace(database, ours.workspaceId, async (transaction) => {
      await enterMemberUser(transaction, ours.userId);
      return transaction.execute(sql`select event_id from calendar_decisions where event_id in (${standup.id}, ${workshop.id})`);
    });
    expect(seenByOthers).toEqual([]);
    expect(dump).not.toContain("secret standup");
    expect(dump.match(/secret workshop/g)).toHaveLength(1);
    expect(dump).toContain(standup.id);
  });
});

describe("where a calendar suggestion goes", () => {
  const day = { date: "2026-12-18", timeZone: amsterdam };

  it("takes the project and task last chosen for the same recurring series in this workspace", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const meetings = await addTask(database, actor, { name: "Meetings", billable: true });
    await changeProjectTasks(database, actor, project.id, [meetings.id]);
    const [monday, friday] = [
      calendarEvent({ seriesId: "weekly", title: "Acme weekly", startsAt: "2026-12-14T09:00:00Z", endsAt: "2026-12-14T10:00:00Z" }),
      calendarEvent({ seriesId: "weekly", title: "Renamed weekly", startsAt: "2026-12-18T09:00:00Z", endsAt: "2026-12-18T10:00:00Z" }),
    ];
    calendar.connect(actor.userId, [monday, friday]);

    expect(await listCalendarSuggestions(database, actor, calendar, day)).toEqual([
      expect.objectContaining({ eventId: monday.id, projectId: null, taskId: null }),
      expect.objectContaining({ eventId: friday.id, projectId: null, taskId: null }),
    ]);
    await approveCalendarSuggestion(database, actor, calendar, { ...day, eventId: monday.id, projectId: project.id, taskId: meetings.id });

    expect(await listCalendarSuggestions(database, actor, calendar, day)).toEqual([
      expect.objectContaining({ eventId: friday.id, projectId: project.id, taskId: meetings.id }),
    ]);
  });

  it("takes them from the same title in this workspace when the series has no earlier choice, and else suggests no project", async () => {
    const actor = await signUp();
    const [website, intranet] = [await projectOf(actor), await projectOf(actor)];
    const [reviewed, sameTitle, otherSeriesSameTitle, chosenSeries, unknown] = [
      calendarEvent({ title: "Design review", startsAt: "2026-12-14T09:00:00Z", endsAt: "2026-12-14T10:00:00Z" }),
      calendarEvent({ title: "  Design review ", startsAt: "2026-12-18T09:00:00Z", endsAt: "2026-12-18T10:00:00Z" }),
      calendarEvent({ seriesId: "new-series", title: "Design review", startsAt: "2026-12-18T10:00:00Z", endsAt: "2026-12-18T11:00:00Z" }),
      calendarEvent({ seriesId: "intranet-sync", title: "Sync", startsAt: "2026-12-15T09:00:00Z", endsAt: "2026-12-15T10:00:00Z" }),
      calendarEvent({ title: "Something new", startsAt: "2026-12-18T12:00:00Z", endsAt: "2026-12-18T13:00:00Z" }),
    ];
    const seriesOverTitle = calendarEvent({ seriesId: "intranet-sync", title: "Design review", startsAt: "2026-12-18T14:00:00Z", endsAt: "2026-12-18T15:00:00Z" });
    calendar.connect(actor.userId, [reviewed, sameTitle, otherSeriesSameTitle, chosenSeries, unknown, seriesOverTitle]);

    await approveCalendarSuggestion(database, actor, calendar, { ...day, eventId: reviewed.id, projectId: website.id });
    await approveCalendarSuggestion(database, actor, calendar, { ...day, eventId: chosenSeries.id, projectId: intranet.id });

    expect(destinationsOf(await listCalendarSuggestions(database, actor, calendar, day))).toEqual([
      ["  Design review ", website.id],
      ["Design review", website.id],
      ["Something new", null],
      ["Design review", intranet.id],
    ]);
  });

  it("follows the latest choice", async () => {
    const actor = await signUp();
    const [website, intranet] = [await projectOf(actor), await projectOf(actor)];
    const [first, second, third] = ["2026-12-14", "2026-12-15", "2026-12-18"].map((date) =>
      calendarEvent({ seriesId: "weekly", title: "Weekly", startsAt: `${date}T09:00:00Z`, endsAt: `${date}T10:00:00Z` }),
    );
    calendar.connect(actor.userId, [first!, second!, third!]);

    await approveCalendarSuggestion(database, actor, calendar, { ...day, eventId: first!.id, projectId: website.id });
    await approveCalendarSuggestion(database, actor, calendar, { ...day, eventId: second!.id, projectId: intranet.id });

    expect(destinationsOf(await listCalendarSuggestions(database, actor, calendar, day))).toEqual([["Weekly", intranet.id]]);
  });

  it("are remembered per workspace and per user", async () => {
    const { actor, sessionCookies } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
    const project = await projectOf(actor);
    const other = await identity.createWorkspace(sessionHeaders(sessionCookies), { name: "Side business" });
    const colleague = await colleagueOf(database, identity, actor);
    const [monday, friday] = [
      calendarEvent({ seriesId: "weekly", title: "Weekly", startsAt: "2026-12-14T09:00:00Z", endsAt: "2026-12-14T10:00:00Z" }),
      calendarEvent({ seriesId: "weekly", title: "Weekly", startsAt: "2026-12-18T09:00:00Z", endsAt: "2026-12-18T10:00:00Z" }),
    ];
    calendar.connect(actor.userId, [monday, friday]);
    calendar.connect(colleague.userId, [friday]);

    await approveCalendarSuggestion(database, actor, calendar, { ...day, eventId: monday.id, projectId: project.id });

    expect(destinationsOf(await listCalendarSuggestions(database, actor, calendar, day))).toEqual([["Weekly", project.id]]);
    expect(destinationsOf(await listCalendarSuggestions(database, other, calendar, day))).toEqual([["Weekly", null]]);
    expect(destinationsOf(await listCalendarSuggestions(database, colleague, calendar, day))).toEqual([["Weekly", null]]);
    const seenByTheColleague = await inWorkspace(database, actor.workspaceId, async (transaction) => {
      await enterMemberUser(transaction, colleague.userId);
      return transaction.execute(sql`select key from calendar_choices`);
    });
    expect(seenByTheColleague).toEqual([]);
  });

  it("leave out a remembered task that is no longer available on the project", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const meetings = await addTask(database, actor, { name: "Meetings", billable: true });
    await changeProjectTasks(database, actor, project.id, [meetings.id]);
    const [monday, friday] = [
      calendarEvent({ seriesId: "weekly", startsAt: "2026-12-14T09:00:00Z", endsAt: "2026-12-14T10:00:00Z" }),
      calendarEvent({ seriesId: "weekly", startsAt: "2026-12-18T09:00:00Z", endsAt: "2026-12-18T10:00:00Z" }),
    ];
    calendar.connect(actor.userId, [monday, friday]);
    await approveCalendarSuggestion(database, actor, calendar, { ...day, eventId: monday.id, projectId: project.id, taskId: meetings.id });

    await archiveTask(database, actor, meetings.id);

    expect(await listCalendarSuggestions(database, actor, calendar, day)).toEqual([expect.objectContaining({ projectId: project.id, taskId: null })]);
  });

  it("keep the remembered project when its task is deleted", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const meetings = await addTask(database, actor, { name: "Meetings", billable: true });
    await changeProjectTasks(database, actor, project.id, [meetings.id]);
    const [monday, friday] = [
      calendarEvent({ seriesId: "weekly", startsAt: "2026-12-14T09:00:00Z", endsAt: "2026-12-14T10:00:00Z" }),
      calendarEvent({ seriesId: "weekly", startsAt: "2026-12-18T09:00:00Z", endsAt: "2026-12-18T10:00:00Z" }),
    ];
    calendar.connect(actor.userId, [monday, friday]);
    const approved = await approveCalendarSuggestion(database, actor, calendar, { ...day, eventId: monday.id, projectId: project.id, taskId: meetings.id });
    await deleteTimeEntry(database, actor, approved.id);

    await deleteTask(database, actor, meetings.id);

    expect(await listCalendarSuggestions(database, actor, calendar, day)).toEqual([expect.objectContaining({ projectId: project.id, taskId: null })]);
    const remembered = await inWorkspace(database, actor.workspaceId, async (transaction) => {
      await enterMemberUser(transaction, actor.userId);
      return transaction.execute(sql`select project_id, task_id from calendar_choices`);
    });
    expect(remembered).toEqual([
      { project_id: project.id, task_id: null },
      { project_id: project.id, task_id: null },
    ]);
  });

  it("stores the title of an event only as a hash", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const event = calendarEvent({ title: "A secret title", startsAt: "2026-12-18T09:00:00Z", endsAt: "2026-12-18T10:00:00Z" });
    calendar.connect(actor.userId, [event]);

    await approveCalendarSuggestion(database, actor, calendar, { ...day, eventId: event.id, projectId: project.id, note: "Shown note" });

    const stored = await inWorkspace(database, actor.workspaceId, async (transaction) => {
      await enterMemberUser(transaction, actor.userId);
      return transaction.execute(sql`select to_jsonb(c) as row from calendar_choices c`);
    });
    expect(stored).toHaveLength(1);
    expect(JSON.stringify(stored)).not.toContain("secret");
  });
});

describe("changing a calendar suggestion before approving it", () => {
  const day = { date: "2026-12-18", timeZone: amsterdam };

  it("approves the project, task, times and note given, and remembers the project and task chosen", async () => {
    const actor = await signUp();
    const [website, intranet] = [await projectOf(actor), await projectOf(actor)];
    const meetings = await addTask(database, actor, { name: "Meetings", billable: true });
    await changeProjectTasks(database, actor, intranet.id, [meetings.id]);
    const [monday, friday] = [
      calendarEvent({ seriesId: "weekly", title: "Weekly", startsAt: "2026-12-14T09:00:00Z", endsAt: "2026-12-14T10:00:00Z" }),
      calendarEvent({ seriesId: "weekly", title: "Weekly", startsAt: "2026-12-18T09:00:00Z", endsAt: "2026-12-18T10:00:00Z" }),
    ];
    calendar.connect(actor.userId, [monday, friday]);
    await approveCalendarSuggestion(database, actor, calendar, { ...day, eventId: monday.id, projectId: website.id });

    const entry = await approveCalendarSuggestion(database, actor, calendar, {
      ...day,
      eventId: friday.id,
      projectId: intranet.id,
      taskId: meetings.id,
      start: "10:15",
      end: "11:45",
      note: "Weekly, and the intranet roadmap",
    });

    expect(entry).toMatchObject({
      date: "2026-12-18",
      durationMinutes: 90,
      startsAt: "2026-12-18T09:15:00.000Z",
      note: "Weekly, and the intranet roadmap",
      source: "calendar",
      project: { id: intranet.id },
      task: { id: meetings.id },
    });
    const next = calendarEvent({ seriesId: "weekly", title: "Weekly", startsAt: "2026-12-18T15:00:00Z", endsAt: "2026-12-18T16:00:00Z" });
    calendar.connect(actor.userId, [next]);
    expect(await listCalendarSuggestions(database, actor, calendar, day)).toEqual([expect.objectContaining({ projectId: intranet.id, taskId: meetings.id })]);
  });

  it("needs both a start and an end later than the start, and keeps the suggestion when they are wrong", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const event = calendarEvent({ startsAt: "2026-12-18T09:00:00Z", endsAt: "2026-12-18T10:00:00Z" });
    calendar.connect(actor.userId, [event]);
    const approval = { ...day, eventId: event.id, projectId: project.id };

    expect(await invalidFieldsOf(approveCalendarSuggestion(database, actor, calendar, { ...approval, start: "10:00" }))).toEqual({
      end: "Enter a start and an end such as 09:00 and 10:30.",
    });
    expect(await invalidFieldsOf(approveCalendarSuggestion(database, actor, calendar, { ...approval, start: "11:00", end: "10:00" }))).toEqual({
      end: "The end must be later than the start.",
    });
    expect(titlesOf(await listCalendarSuggestions(database, actor, calendar, day))).toEqual(["Meeting"]);
  });

  it("starts the hour at the time given on a day its clocks change, with the duration on the wall clock as a typed hour has", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const event = calendarEvent({ startsAt: "2026-03-29T06:00:00Z", endsAt: "2026-03-29T07:00:00Z" });
    calendar.connect(actor.userId, [event]);

    const entry = await approveCalendarSuggestion(database, actor, calendar, {
      date: "2026-03-29",
      timeZone: amsterdam,
      eventId: event.id,
      projectId: project.id,
      start: "01:30",
      end: "03:30",
    });

    expect(entry).toMatchObject({ startsAt: "2026-03-29T00:30:00.000Z", durationMinutes: 120 });
  });
});

describe("approving all calendar suggestions of a day", () => {
  const day = { date: "2026-12-18", timeZone: amsterdam };

  it("approves only the suggestions of that day that have a project", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const meetings = await addTask(database, actor, { name: "Meetings", billable: true });
    await changeProjectTasks(database, actor, project.id, [meetings.id]);
    const [chosen, earlierDay, sameDay, sameTitle, noProject] = [
      calendarEvent({ seriesId: "weekly", title: "Weekly", startsAt: "2026-12-11T09:00:00Z", endsAt: "2026-12-11T10:00:00Z" }),
      calendarEvent({ seriesId: "weekly", title: "Weekly", startsAt: "2026-12-14T09:00:00Z", endsAt: "2026-12-14T10:00:00Z" }),
      calendarEvent({ seriesId: "weekly", title: "Weekly", startsAt: "2026-12-18T09:00:00Z", endsAt: "2026-12-18T10:00:00Z" }),
      calendarEvent({ title: "Weekly", startsAt: "2026-12-18T13:00:00Z", endsAt: "2026-12-18T13:30:00Z" }),
      calendarEvent({ title: "Lunch", startsAt: "2026-12-18T11:00:00Z", endsAt: "2026-12-18T12:00:00Z" }),
    ];
    calendar.connect(actor.userId, [chosen, earlierDay, sameDay, sameTitle, noProject]);
    await approveCalendarSuggestion(database, actor, calendar, { ...day, eventId: chosen.id, projectId: project.id, taskId: meetings.id });

    const entries = await approveAllCalendarSuggestions(database, actor, calendar, day);

    expect(entries).toEqual([
      expect.objectContaining({ startsAt: "2026-12-18T09:00:00.000Z", durationMinutes: 60, note: "Weekly", source: "calendar", project: expect.objectContaining({ id: project.id }), task: expect.objectContaining({ id: meetings.id }) }),
      expect.objectContaining({ startsAt: "2026-12-18T13:00:00.000Z", durationMinutes: 30, note: "Weekly", task: expect.objectContaining({ id: meetings.id }) }),
    ]);
    expect(await listCalendarSuggestions(database, actor, calendar, day)).toEqual([
      expect.objectContaining({ eventId: earlierDay.id, projectId: project.id }),
      expect.objectContaining({ eventId: noProject.id, projectId: null }),
    ]);
  });

  it("leaves a suggestion that overlaps one it approved, as approving one at a time does", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const [chosen, first, overlapping, later] = [
      calendarEvent({ seriesId: "weekly", title: "Weekly", startsAt: "2026-12-11T09:00:00Z", endsAt: "2026-12-11T10:00:00Z" }),
      calendarEvent({ seriesId: "weekly", title: "Weekly", startsAt: "2026-12-18T09:00:00Z", endsAt: "2026-12-18T10:00:00Z" }),
      calendarEvent({ title: "Weekly", startsAt: "2026-12-18T09:30:00Z", endsAt: "2026-12-18T10:30:00Z" }),
      calendarEvent({ title: "Weekly", startsAt: "2026-12-18T10:30:00Z", endsAt: "2026-12-18T11:00:00Z" }),
    ];
    calendar.connect(actor.userId, [chosen, first, overlapping, later]);
    await approveCalendarSuggestion(database, actor, calendar, { ...day, eventId: chosen.id, projectId: project.id });

    const entries = await approveAllCalendarSuggestions(database, actor, calendar, day);

    expect(entries.map(({ startsAt }) => startsAt)).toEqual(["2026-12-18T09:00:00.000Z", "2026-12-18T10:30:00.000Z"]);
    expect(await listCalendarSuggestions(database, actor, calendar, day)).toEqual([]);
  });

  it("approves nothing on a day without suggestions that have a project", async () => {
    const actor = await signUp();
    calendar.connect(actor.userId, [calendarEvent({ startsAt: "2026-12-18T09:00:00Z", endsAt: "2026-12-18T10:00:00Z" })]);

    expect(await approveAllCalendarSuggestions(database, actor, calendar, day)).toEqual([]);
    expect(await listCalendarSuggestions(database, actor, calendar, day)).toHaveLength(1);
  });
});
