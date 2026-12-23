import { randomUUID } from "node:crypto";
import { asMemberUser, closeDatabase, createDatabase, ignoredGaps, inWorkspace, members } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { hourWithTimes } from "../../../test/hours";
import { testIdentityOptions } from "../../../test/identity";
import { invalidFieldsOf } from "../../../test/invalid-input";
import { colleagueOf } from "../../../test/members";
import { createIdentity, type Actor } from "../../identity/identity";
import { addClient } from "../add-client";
import { addProject } from "../add-project";
import { addTask } from "../add-task";
import { approveAllSuggestions } from "../approve-all-suggestions";
import { archiveTask } from "../archive-task";
import { approveCalendarSuggestion } from "../calendar/calendar-suggestions";
import { calendarEvent, fakeCalendar } from "../calendar/fake-calendar";
import { changeProjectTasks } from "../change-project-tasks";
import { deleteTimeEntry } from "../delete-time-entry";
import { listTimeEntries } from "../list-time-entries";
import { ActivityUnavailable, combinedActivity, type ActivityMoment, type ProviderActivity } from "./activity-source";
import { ActivitySuggestionNotFound, approveActivitySuggestion, ignoreActivitySuggestion, listActivitySuggestions, neverSuggestActivityFrom } from "./activity-suggestions";
import { activityMoment, fakeActivitySource, repository } from "./fake-activity-source";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const day = { date: "2026-12-18", timeZone: "Europe/Amsterdam" };
const calendar = fakeCalendar();
const activity = fakeActivitySource();
const sources = { activity, calendar };

const portal = "acme/portal";
const shop = "northwind/shop";

function at(time: string, date = day.date) {
  return `${date}T${time}${time.length === 5 ? ":00" : ""}+01:00`;
}

function momentAt(place: string, time: string) {
  return activityMoment({ places: [repository(place)], at: at(time) });
}

function momentsAt(place: string, ...times: string[]) {
  return times.map((time) => momentAt(place, time));
}

function meeting(title: string, start: string, end: string, date = day.date) {
  return calendarEvent({ title, startsAt: at(start, date), endsAt: at(end, date) });
}

async function signUp() {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  return actor;
}

async function projectNamed(actor: Actor, name: string) {
  const client = await addClient(database, actor, { name, street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" });
  return addProject(database, actor, { clientId: client.id, name, hourlyRate: { amount: 9550, currency: "EUR" }, startsOn: "2026-12-01" });
}

interface GoesTo {
  projectId: string;
  taskId?: string;
}

async function choosePlace(actor: Actor, place: string, goesTo: GoesTo) {
  const earlier = { ...day, date: "2026-12-02" };
  activity.connect(actor.userId, [activityMoment({ places: [repository(place)], at: at("12:00", earlier.date) })]);
  const { suggestions: [question] } = await listActivitySuggestions(database, actor, sources, earlier);
  await approveActivitySuggestion(database, actor, sources, { ...earlier, ...goesTo, id: question!.id, duration: "0:10" });
}

async function chooseTitle(actor: Actor, title: string, date: string, goesTo: GoesTo) {
  const event = meeting(title, "12:00", "12:15", date);
  calendar.connect(actor.userId, [event]);
  await approveCalendarSuggestion(database, actor, calendar, { ...day, date, ...goesTo, eventId: event.id });
}

async function withProjects() {
  const actor = await signUp();
  const [acme, northwind] = [await projectNamed(actor, "Acme"), await projectNamed(actor, "Northwind")];
  await choosePlace(actor, portal, { projectId: acme.id });
  await choosePlace(actor, shop, { projectId: northwind.id });
  return { actor, acme, northwind };
}

async function withMoments(...moments: ActivityMoment[]) {
  const context = await withProjects();
  activity.connect(context.actor.userId, moments);
  return context;
}

async function gapsOf(actor: Actor) {
  return (await listActivitySuggestions(database, actor, sources, day)).suggestions.flatMap((suggestion) => (suggestion.kind === "gap_question" ? [suggestion] : []));
}

async function gapTimesOf(actor: Actor) {
  return (await gapsOf(actor)).map(({ start, end }) => `${start} to ${end}`);
}

async function shownTo(actor: Actor, names: Record<string, string>) {
  return (await listActivitySuggestions(database, actor, sources, day)).suggestions.map((suggestion) => {
    const project = names[suggestion.projectId!];
    if (suggestion.kind === "moment_question") return `how long at ${suggestion.moments[0]!.time} (${project})`;
    return `${suggestion.kind === "block" ? "" : "gap "}${suggestion.start} to ${suggestion.end} (${project})`;
  });
}

function hourBetween(actor: Actor, projectId: string, start: string, end: string, taskId?: string) {
  return hourWithTimes(database, actor, { projectId, ...(taskId ? { taskId } : {}), startsAt: at(start), endsAt: at(end) });
}

async function answerWithDuration(actor: Actor, moment: ActivityMoment, projectId: string, duration: string) {
  activity.connect(actor.userId, [moment]);
  const { suggestions } = await listActivitySuggestions(database, actor, sources, day);
  const question = suggestions.find(({ kind }) => kind === "moment_question")!;
  await approveActivitySuggestion(database, actor, sources, { ...day, id: question.id, projectId, duration });
}

describe("the worked examples of the spec", () => {
  it("1: blocks around meetings, a moment question for the evening and a gap question at the start of the afternoon", async () => {
    const { actor, acme, northwind } = await withProjects();
    await chooseTitle(actor, "Standup", "2026-12-03", { projectId: acme.id });
    await chooseTitle(actor, "Sprint review", "2026-12-04", { projectId: acme.id });
    calendar.connect(actor.userId, [meeting("Standup", "09:00", "09:15"), meeting("Sprint review", "11:00", "12:00")]);
    activity.connect(actor.userId, [
      ...momentsAt(portal, "09:32", "09:58", "10:21", "10:44", "16:05", "16:18", "21:40"),
      ...momentsAt(shop, "13:20", "13:41", "14:30", "15:12", "15:40"),
    ]);

    expect(await shownTo(actor, { [acme.id]: "Acme", [northwind.id]: "Northwind" })).toEqual([
      "09:15 to 10:45 (Acme)",
      "13:05 to 13:45 (Northwind)",
      "gap 13:45 to 14:15 (Northwind)",
      "14:15 to 15:40 (Northwind)",
      "15:50 to 16:20 (Acme)",
      "how long at 21:40 (Acme)",
    ]);
  });

  it("2: a gap question from a single moment, whose moment question goes once the gap is approved", async () => {
    const { actor, acme, northwind } = await withProjects();
    const names = { [acme.id]: "Acme", [northwind.id]: "Northwind" };
    await chooseTitle(actor, "Standup", "2026-12-03", { projectId: northwind.id });
    calendar.connect(actor.userId, [meeting("Standup", "09:00", "09:30")]);
    activity.connect(actor.userId, [...momentsAt(shop, "09:48", "10:20", "10:55", "11:25"), ...momentsAt(portal, "13:05", "16:48", "16:55")]);

    expect(await shownTo(actor, names)).toEqual([
      "09:30 to 11:25 (Northwind)",
      "how long at 13:05 (Acme)",
      "gap 13:05 to 16:30 (Acme)",
      "16:30 to 16:55 (Acme)",
    ]);

    const [gap] = await gapsOf(actor);
    const entry = await approveActivitySuggestion(database, actor, sources, { ...day, id: gap!.id, projectId: acme.id });

    expect(entry).toMatchObject({ startsAt: "2026-12-18T12:05:00.000Z", durationMinutes: 205, project: { id: acme.id } });
    expect(await shownTo(actor, names)).toEqual(["09:30 to 11:25 (Northwind)", "16:30 to 16:55 (Acme)"]);
  });
});

describe("a gap question", () => {
  it("carries its times, project and task, and no moments", async () => {
    const { actor, acme } = await withMoments(...momentsAt(portal, "09:15", "09:30", "10:15", "11:10", "11:25"));

    expect(await gapsOf(actor)).toEqual([
      {
        id: expect.stringMatching(/^[0-9a-f]{64}$/),
        kind: "gap_question",
        date: "2026-12-18",
        start: "10:15",
        end: "10:55",
        minutes: 40,
        startsAt: "2026-12-18T09:15:00.000Z",
        endsAt: "2026-12-18T09:55:00.000Z",
        projectId: acme.id,
        taskId: null,
      },
    ]);
  });

  it("is asked from 30 minutes up to 4 hours", async () => {
    const { actor, acme } = await withMoments();
    await hourBetween(actor, acme.id, "08:00", "09:00");
    await hourBetween(actor, acme.id, "09:29", "10:00");
    await hourBetween(actor, acme.id, "10:30", "11:00");
    await hourBetween(actor, acme.id, "15:00", "16:00");
    await hourBetween(actor, acme.id, "20:01", "21:00");

    expect(await gapTimesOf(actor)).toEqual(["10:00 to 10:30", "11:00 to 15:00"]);
  });

  it("is not asked between two projects, or next to work without a project", async () => {
    const { actor } = await withMoments(...momentsAt(portal, "09:00", "14:00"), ...momentsAt(shop, "11:00"));
    expect(await gapTimesOf(actor)).toEqual([]);

    activity.connect(actor.userId, [...momentsAt(portal, "09:00", "14:00"), ...momentsAt("acme/unknown", "11:00")]);
    expect(await gapTimesOf(actor)).toEqual([]);

    activity.connect(actor.userId, momentsAt(portal, "09:00", "12:00"));
    calendar.connect(actor.userId, [meeting("Never approved", "10:00", "10:15")]);
    expect(await gapTimesOf(actor)).toEqual([]);
  });

  it("is not asked over work on another project that starts earlier and lasts longer", async () => {
    const { actor } = await withMoments(...momentsAt(portal, "10:05", "11:30"), ...momentsAt(shop, "10:10", "10:20"));

    expect(await gapTimesOf(actor)).toEqual([]);
  });

  it("is not asked next to a moment of another project that falls within the rounding or lead-in of a block", async () => {
    const { actor } = await withMoments(...momentsAt(portal, "10:20", "10:41", "12:00"), ...momentsAt(shop, "10:42"));
    expect(await gapTimesOf(actor)).toEqual([]);

    activity.connect(actor.userId, [...momentsAt(portal, "10:00", "12:00", "12:20"), ...momentsAt(shop, "11:50")]);
    expect(await gapTimesOf(actor)).toEqual([]);
  });

  it("does not start or end at a commit made with an agent, and is still asked over one from any place", async () => {
    const { actor } = await withMoments(...momentsAt(portal, "09:00", "12:00"));
    const withAgent = (place: string, time: string) => ({ ...momentAt(place, time), madeWithAgent: true });
    expect(await gapTimesOf(actor)).toEqual(["09:00 to 12:00"]);

    activity.connect(actor.userId, [...momentsAt(portal, "09:00", "12:00"), withAgent(portal, "10:00"), withAgent(shop, "10:30"), withAgent("acme/unknown", "11:00"), withAgent(portal, "14:00")]);

    expect(await gapTimesOf(actor)).toEqual(["09:00 to 12:00"]);
  });

  it("is still asked over a commit made with an agent that was answered when such commits still counted", async () => {
    const { actor, acme } = await withMoments();
    await hourBetween(actor, acme.id, "10:00", "11:00");
    await hourBetween(actor, acme.id, "14:00", "15:00");
    const answered = momentAt(portal, "12:30");
    await answerWithDuration(actor, answered, acme.id, "1:30");

    activity.connect(actor.userId, [{ ...answered, madeWithAgent: true }]);

    expect(await gapTimesOf(actor)).toEqual(["11:00 to 14:00"]);
  });

  it("is not asked over a moment the user already answered with a duration or ignored", async () => {
    const { actor, northwind } = await withMoments(...momentsAt(portal, "09:00", "11:00", "13:00"), ...momentsAt(shop, "10:00", "12:00"));
    const questionAt = async (time: string) => (await listActivitySuggestions(database, actor, sources, day)).suggestions.find((suggestion) => suggestion.kind === "moment_question" && suggestion.moments[0]!.time === time)!.id;

    await approveActivitySuggestion(database, actor, sources, { ...day, id: await questionAt("10:00"), projectId: northwind.id, duration: "1:00" });
    await ignoreActivitySuggestion(database, actor, sources, { ...day, id: await questionAt("12:00") });

    expect(await gapTimesOf(actor)).toEqual([]);
  });

  it("is still asked next to the hour a moment question became, when the moment falls some seconds after its end", async () => {
    const { actor, acme } = await withMoments(...momentsAt(portal, "13:05:40", "16:48", "16:55"));
    const { suggestions: [question] } = await listActivitySuggestions(database, actor, sources, day);

    await approveActivitySuggestion(database, actor, sources, { ...day, id: question!.id, projectId: acme.id, start: "12:35", end: "13:05" });

    expect(await gapTimesOf(actor)).toEqual(["13:05 to 16:30"]);
  });

  it("is still asked next to the hour a block became, when it was approved with an earlier end", async () => {
    const { actor, acme } = await withMoments(...momentsAt(portal, "10:00", "10:20", "10:41", "12:00"));
    const { suggestions: [block] } = await listActivitySuggestions(database, actor, sources, day);

    await approveActivitySuggestion(database, actor, sources, { ...day, id: block!.id, projectId: acme.id, start: "09:45", end: "10:40" });

    expect(await gapTimesOf(actor)).toEqual(["10:40 to 12:00"]);
  });

  it("is not asked over a moment in the middle that was answered with a duration", async () => {
    const { actor, acme } = await withMoments();
    await hourBetween(actor, acme.id, "10:00", "11:00");
    await hourBetween(actor, acme.id, "14:00", "15:00");
    await answerWithDuration(actor, momentAt(portal, "12:30"), acme.id, "1:30");

    expect(await gapTimesOf(actor)).toEqual([]);
  });

  it("is not asked over an answered moment whose place is never suggested since", async () => {
    const { actor, acme } = await withMoments();
    await hourBetween(actor, acme.id, "10:00", "11:00");
    await hourBetween(actor, acme.id, "14:00", "15:00");
    const answered = momentAt(portal, "12:30");
    await answerWithDuration(actor, answered, acme.id, "1:30");
    const later = momentAt(portal, "20:00");
    activity.connect(actor.userId, [answered, later]);
    const { suggestions } = await listActivitySuggestions(database, actor, sources, day);
    const question = suggestions.find(({ kind }) => kind === "moment_question")!;

    await neverSuggestActivityFrom(database, actor, sources, { ...day, id: question.id, place: repository(portal) });

    expect(await gapTimesOf(actor)).toEqual([]);
  });

  it("is not asked while a source cannot be reached, because its moments may lie in the stretch", async () => {
    const { actor, acme } = await withMoments();
    await hourBetween(actor, acme.id, "10:00", "11:00");
    await hourBetween(actor, acme.id, "14:00", "15:00");
    const [gap] = await gapsOf(actor);
    const unreachable: ProviderActivity = { provider: "github", momentsOf: () => Promise.reject(new ActivityUnavailable()) };
    const failing = { activity: combinedActivity([unreachable]), calendar };

    expect(await listActivitySuggestions(database, actor, failing, day)).toEqual({ suggestions: [], sessionMoments: [], unavailableSources: ["github"] });
    await expect(approveActivitySuggestion(database, actor, failing, { ...day, id: gap!.id, projectId: acme.id })).rejects.toThrow(ActivityUnavailable);
  });

  it("is asked over an answered moment at most 15 minutes from an hour on its project", async () => {
    const { actor, acme } = await withMoments();
    await hourBetween(actor, acme.id, "09:00", "10:00");
    await hourBetween(actor, acme.id, "13:00", "14:00");

    await answerWithDuration(actor, momentAt(portal, "10:15"), acme.id, "0:10");
    expect(await gapTimesOf(actor)).toEqual(["10:00 to 13:00"]);

    await answerWithDuration(actor, momentAt(portal, "10:16"), acme.id, "0:10");
    expect(await gapTimesOf(actor)).toEqual([]);
  });

  it("is not asked over an answered moment of another project, however close to an hour", async () => {
    const { actor, acme, northwind } = await withMoments();
    await hourBetween(actor, acme.id, "09:00", "10:00");
    await hourBetween(actor, acme.id, "13:00", "14:00");
    await answerWithDuration(actor, momentAt(shop, "10:10"), northwind.id, "1:00");

    expect(await gapTimesOf(actor)).toEqual([]);
  });

  it("is not asked over an answered moment of another project in the minute an hour ended", async () => {
    const { actor, acme, northwind } = await withMoments();
    await answerWithDuration(actor, momentAt(shop, "10:00:48"), northwind.id, "1:00");
    await hourBetween(actor, acme.id, "09:00", "10:00");
    await hourBetween(actor, acme.id, "13:00", "14:00");

    expect(await gapTimesOf(actor)).toEqual([]);
  });

  it("is not asked over an answered moment with other work between it and the hour", async () => {
    const { actor, acme } = await withMoments();
    await hourBetween(actor, acme.id, "09:00", "10:00");
    const answered = momentAt(portal, "10:12");
    await answerWithDuration(actor, answered, acme.id, "1:00");
    activity.connect(actor.userId, [answered, ...momentsAt(portal, "10:05", "13:00")]);

    expect(await gapTimesOf(actor)).toEqual([]);
  });

  it("is still asked before the hour a block became, when it was approved with a later start", async () => {
    const { actor, acme } = await withMoments(...momentsAt(portal, "08:00", "10:00", "10:20", "10:41"));
    const { suggestions } = await listActivitySuggestions(database, actor, sources, day);
    const block = suggestions.find(({ kind }) => kind === "block")!;

    await approveActivitySuggestion(database, actor, sources, { ...day, id: block.id, projectId: acme.id, start: "10:05", end: "10:45" });

    expect(await gapTimesOf(actor)).toEqual(["08:00 to 10:05"]);
  });

  it("lies next to calendar suggestions that have a project and are not approved yet", async () => {
    const { actor, acme } = await withMoments(...momentsAt(portal, "12:00"));
    await chooseTitle(actor, "Standup", "2026-12-03", { projectId: acme.id });
    calendar.connect(actor.userId, [meeting("Standup", "09:00", "10:00"), meeting("Standup", "14:00", "15:00")]);

    expect((await gapsOf(actor)).map(({ start, end, projectId }) => [start, end, projectId])).toEqual([
      ["10:00", "12:00", acme.id],
      ["12:00", "14:00", acme.id],
    ]);
  });

  it("leaves the question about a moment right after an hour that does not cover it", async () => {
    const { actor, northwind } = await withMoments(...momentsAt(portal, "11:01:10"));
    await hourBetween(actor, northwind.id, "10:00", "11:00");

    expect((await listActivitySuggestions(database, actor, sources, day)).suggestions.map(({ kind }) => kind)).toEqual(["moment_question"]);
  });

  it("is not asked across two days in the user's time zone", async () => {
    const { actor } = await withProjects();
    const acrossMidnight = [activityMoment({ places: [repository(portal)], at: at("23:30", "2026-12-17") }), activityMoment({ places: [repository(portal)], at: at("01:00") })];
    activity.connect(actor.userId, acrossMidnight);

    expect(await gapTimesOf(actor)).toEqual([]);
    expect((await listActivitySuggestions(database, actor, sources, { ...day, timeZone: "America/New_York" })).suggestions.map(({ kind }) => kind)).toEqual([
      "moment_question",
      "gap_question",
      "moment_question",
    ]);
  });

  it("lies next to hours with times too, and has the task only when both sides have it", async () => {
    const { actor, acme } = await withMoments();
    const [development, design] = [await addTask(database, actor, { name: "Development", billable: true }), await addTask(database, actor, { name: "Design", billable: true })];
    await changeProjectTasks(database, actor, acme.id, [development.id, design.id]);
    await hourBetween(actor, acme.id, "09:00", "10:00", development.id);
    await hourBetween(actor, acme.id, "11:00", "12:00", development.id);
    await hourBetween(actor, acme.id, "13:00", "14:00", design.id);

    expect((await gapsOf(actor)).map(({ start, end, projectId, taskId }) => [start, end, projectId, taskId])).toEqual([
      ["10:00", "11:00", acme.id, development.id],
      ["12:00", "13:00", acme.id, null],
    ]);

    await archiveTask(database, actor, development.id);
    expect((await gapsOf(actor)).map(({ taskId }) => taskId)).toEqual([null, null]);
  });

  it("belongs to the user: a colleague neither sees nor approves it", async () => {
    const { actor, acme } = await withMoments(...momentsAt(portal, "09:00", "11:00"));
    const colleague = await colleagueOf(database, identity, actor);
    activity.connect(colleague.userId, []);
    const [gap] = await gapsOf(actor);

    expect(await gapsOf(colleague)).toEqual([]);
    await expect(approveActivitySuggestion(database, colleague, sources, { ...day, id: gap!.id, projectId: acme.id })).rejects.toThrow(ActivitySuggestionNotFound);
  });

  it("has no place that can be marked as never suggested", async () => {
    const { actor } = await withMoments(...momentsAt(portal, "09:00", "11:00"));
    const [gap] = await gapsOf(actor);

    expect(await invalidFieldsOf(neverSuggestActivityFrom(database, actor, sources, { ...day, id: gap!.id, place: repository(portal) }))).toEqual({
      place: "Choose a place of this suggestion.",
    });
  });
});

describe("a gap question at single moments with seconds", () => {
  it("has its edges on their whole minutes, and the hour it adds has no seconds", async () => {
    const { actor, acme } = await withMoments(...momentsAt(portal, "15:43:48", "17:20:40"));

    expect(await shownTo(actor, { [acme.id]: "Acme" })).toEqual(["how long at 15:43 (Acme)", "gap 15:43 to 17:20 (Acme)", "how long at 17:20 (Acme)"]);
    const [gap] = await gapsOf(actor);
    expect(gap).toMatchObject({ startsAt: "2026-12-18T14:43:00.000Z", endsAt: "2026-12-18T16:20:00.000Z", minutes: 97 });

    const entry = await approveActivitySuggestion(database, actor, sources, { ...day, id: gap!.id, projectId: acme.id });

    expect(entry).toMatchObject({ startsAt: "2026-12-18T14:43:00.000Z", durationMinutes: 97 });
    expect(await shownTo(actor, { [acme.id]: "Acme" })).toEqual([]);
  });

  it("is asked from 30 minutes up to 4 hours between those whole minutes", async () => {
    const { actor, acme } = await withMoments(...momentsAt(portal, "10:00:50", "15:00:40", "19:01:10"));
    await hourBetween(actor, acme.id, "10:30", "11:00");

    expect(await gapTimesOf(actor)).toEqual(["10:00 to 10:30", "11:00 to 15:00"]);
  });

  it("is not asked from a moment in the minute an hour on another project ended, and neither is the moment question", async () => {
    const { actor, acme, northwind } = await withMoments(...momentsAt(portal, "10:00:48", "12:00"));
    await hourBetween(actor, northwind.id, "09:00", "10:00");

    expect(await shownTo(actor, { [acme.id]: "Acme" })).toEqual(["how long at 12:00 (Acme)"]);
  });

  it("keeps the question after it when the one before it is approved", async () => {
    const { actor, acme } = await withMoments(...momentsAt(portal, "09:00:10", "11:00:40", "13:00:20"));
    const [morning, afternoon] = await gapsOf(actor);

    await approveActivitySuggestion(database, actor, sources, { ...day, id: morning!.id, projectId: acme.id });

    expect(await gapsOf(actor)).toEqual([afternoon]);
  });

  it("is asked next to other work on another project within the minute of a moment", async () => {
    const { actor, northwind } = await withProjects();
    await chooseTitle(actor, "Standup", "2026-12-03", { projectId: northwind.id });
    calendar.connect(actor.userId, [meeting("Standup", "09:00", "10:00")]);
    activity.connect(actor.userId, [...momentsAt(portal, "10:00:48", "12:00:20"), momentAt(shop, "12:00:50")]);

    expect(await gapTimesOf(actor)).toEqual(["10:00 to 12:00"]);
  });

  it("ends the moment questions on both edges when it is approved on another project", async () => {
    const { actor, northwind } = await withMoments(...momentsAt(portal, "15:43:48", "17:20:40"));
    const [gap] = await gapsOf(actor);

    await approveActivitySuggestion(database, actor, sources, { ...day, id: gap!.id, projectId: northwind.id });

    expect((await listActivitySuggestions(database, actor, sources, day)).suggestions).toEqual([]);
  });

  it("leaves the question at its end when it is approved with an earlier end", async () => {
    const { actor, acme } = await withMoments(...momentsAt(portal, "15:43:48", "17:20:40"));
    const [gap] = await gapsOf(actor);

    await approveActivitySuggestion(database, actor, sources, { ...day, id: gap!.id, projectId: acme.id, start: "15:43", end: "17:00" });

    expect(await shownTo(actor, { [acme.id]: "Acme" })).toEqual(["how long at 17:20 (Acme)"]);
  });

  it("comes back with the moment questions on its edges when the hour it became is deleted", async () => {
    const { actor, acme } = await withMoments(...momentsAt(portal, "09:00:10", "11:00:40", "13:00:20"));
    const before = await listActivitySuggestions(database, actor, sources, day);
    const [gap] = await gapsOf(actor);
    const entry = await approveActivitySuggestion(database, actor, sources, { ...day, id: gap!.id, projectId: acme.id });

    await deleteTimeEntry(database, actor, entry.id);

    expect(await listActivitySuggestions(database, actor, sources, day)).toEqual(before);
  });

  it("is followed by one on the project it was approved on, when that is another than proposed", async () => {
    const { actor, northwind } = await withMoments(...momentsAt(portal, "09:00:10", "11:00:40"));
    await hourBetween(actor, northwind.id, "13:00", "14:00");
    const [gap] = await gapsOf(actor);

    await approveActivitySuggestion(database, actor, sources, { ...day, id: gap!.id, projectId: northwind.id });

    expect(await shownTo(actor, { [northwind.id]: "Northwind" })).toEqual(["gap 11:00 to 13:00 (Northwind)"]);
  });

  it("does not come back when it was ignored while its edges still had seconds", async () => {
    const { actor } = await withMoments(...momentsAt(portal, "15:43:48", "17:20:40"));
    await asMemberUser(database, actor.userId, (transaction) =>
      transaction.insert(ignoredGaps).values({ userId: actor.userId, startsAt: new Date(at("15:43:48")), endsAt: new Date(at("17:20:40")) }),
    );

    expect(await gapTimesOf(actor)).toEqual([]);
  });

  it("starts at the end of an hour that ended within the same minute", async () => {
    const { actor, acme } = await withMoments(...momentsAt(portal, "10:00:48", "12:00"));
    await hourBetween(actor, acme.id, "09:00", "10:00:30");

    expect(await gapsOf(actor)).toEqual([expect.objectContaining({ startsAt: "2026-12-18T09:00:30.000Z", endsAt: "2026-12-18T11:00:00.000Z" })]);
  });
});

describe("approving a gap question", () => {
  it("adds an ordinary hour with the source of the channel that added it", async () => {
    const { actor, acme } = await withMoments(...momentsAt(portal, "09:00", "11:00", "13:00"));
    const viaApp: Actor = { ...actor, channel: { source: "mcp", app: "Claude" } };
    const approveFirst = async (by: Actor) => {
      const [gap] = await gapsOf(actor);
      return approveActivitySuggestion(database, by, sources, { ...day, id: gap!.id, projectId: acme.id });
    };

    expect(await approveFirst(actor)).toMatchObject({ date: day.date, durationMinutes: 120, startsAt: "2026-12-18T08:00:00.000Z", note: null, source: "web", sourceApp: null });
    expect(await approveFirst(viaApp)).toMatchObject({ durationMinutes: 120, source: "mcp", sourceApp: "Claude" });
    expect(await gapsOf(actor)).toEqual([]);
  });

  it("takes another project, task, times and note, and asks about what is left", async () => {
    const { actor, northwind } = await withMoments(...momentsAt(portal, "09:00", "12:00"));
    const support = await addTask(database, actor, { name: "Support", billable: true });
    await changeProjectTasks(database, actor, northwind.id, [support.id]);
    const [gap] = await gapsOf(actor);
    const answer = { ...day, id: gap!.id, projectId: northwind.id, taskId: support.id };

    expect(await invalidFieldsOf(approveActivitySuggestion(database, actor, sources, { ...answer, duration: "1:00" }))).toEqual({
      duration: "This suggestion has times. Give a start and an end to change them.",
    });
    expect(await approveActivitySuggestion(database, actor, sources, { ...answer, start: "10:00", end: "11:00", note: "A call" })).toMatchObject({
      startsAt: "2026-12-18T09:00:00.000Z",
      durationMinutes: 60,
      note: "A call",
      project: { id: northwind.id },
      task: { id: support.id },
    });
    expect(await gapsOf(actor)).toEqual([]);
  });

  it("ends the moment questions on both of its edges, also when a moment falls within a minute", async () => {
    const { actor, acme } = await withMoments(...momentsAt(portal, "09:00:20", "11:00:40"));
    const [gap] = await gapsOf(actor);

    await approveActivitySuggestion(database, actor, sources, { ...day, id: gap!.id, projectId: acme.id, start: "09:00", end: "11:00" });

    expect((await listActivitySuggestions(database, actor, sources, day)).suggestions).toEqual([]);
  });

  it("happens once, even when asked twice at the same moment", async () => {
    const { actor, acme } = await withMoments(...momentsAt(portal, "09:00", "11:00"));
    const [gap] = await gapsOf(actor);
    const approval = { ...day, id: gap!.id, projectId: acme.id };

    const outcomes = await Promise.allSettled([approveActivitySuggestion(database, actor, sources, approval), approveActivitySuggestion(database, actor, sources, approval)]);

    expect(outcomes.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await listTimeEntries(database, actor))[0]!.entries).toHaveLength(1);
  });

  it("is never part of approving all", async () => {
    const { actor } = await withMoments(...momentsAt(portal, "09:00", "09:10", "11:00", "11:10"));
    expect(await gapTimesOf(actor)).toEqual(["09:10 to 10:45"]);

    expect((await approveAllSuggestions(database, actor, sources, day)).map(({ source }) => source)).toEqual(["activity", "activity"]);

    expect(await gapTimesOf(actor)).toEqual(["09:10 to 10:45"]);
  });
});

describe("ignoring a gap question", () => {
  it("remembers its start and end for the user in every workspace, adds no hour and leaves other stretches", async () => {
    const { actor } = await withMoments(...momentsAt(portal, "09:00", "11:00", "13:00"));
    const { actor: other, acme: otherProject } = await withProjects();
    const elsewhere: Actor = { ...actor, workspaceId: other.workspaceId, role: "member" };
    await inWorkspace(database, other.workspaceId, (transaction) => transaction.insert(members).values({ workspaceId: other.workspaceId, userId: actor.userId, role: "member" }));
    const [morning] = await gapsOf(actor);
    const hoursBefore = await listTimeEntries(database, actor);

    await ignoreActivitySuggestion(database, actor, sources, { ...day, id: morning!.id });

    expect(await gapTimesOf(actor)).toEqual(["11:00 to 13:00"]);
    expect(await listTimeEntries(database, actor)).toEqual(hoursBefore);
    await expect(ignoreActivitySuggestion(database, actor, sources, { ...day, id: morning!.id })).rejects.toThrow(ActivitySuggestionNotFound);

    await hourBetween(elsewhere, otherProject.id, "08:00", "09:00");
    await hourBetween(elsewhere, otherProject.id, "11:00", "12:00");
    activity.connect(actor.userId, []);
    expect(await gapTimesOf(elsewhere)).toEqual([]);
  });

  it("is stored for the user alone, without anything of the project", async () => {
    const { actor } = await withMoments(...momentsAt(portal, "09:00", "11:00"));
    const colleague = await colleagueOf(database, identity, actor);
    const [gap] = await gapsOf(actor);
    const storedFor = ({ userId }: Actor) => asMemberUser(database, userId, (transaction) => transaction.select().from(ignoredGaps));

    await ignoreActivitySuggestion(database, actor, sources, { ...day, id: gap!.id });

    expect(await storedFor(actor)).toEqual([{ userId: actor.userId, startsAt: new Date(at("09:00")), endsAt: new Date(at("11:00")), createdAt: expect.any(Date) }]);
    expect(await storedFor(colleague)).toEqual([]);
  });
});
