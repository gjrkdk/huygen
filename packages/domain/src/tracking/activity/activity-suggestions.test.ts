import { randomUUID } from "node:crypto";
import { asMemberUser, closeDatabase, createDatabase, eq, handledMoments, inWorkspace, members } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../../test/identity";
import { invalidFieldsOf } from "../../../test/invalid-input";
import { colleagueOf } from "../../../test/members";
import { createDraftInvoice } from "../../billing/create-draft-invoice";
import { createIdentity, type Actor } from "../../identity/identity";
import { addClient } from "../add-client";
import { addProject } from "../add-project";
import { addTask } from "../add-task";
import { CalendarUnavailable } from "../calendar/calendar";
import { ignoreCalendarSuggestion } from "../calendar/calendar-suggestions";
import { calendarEvent, fakeCalendar } from "../calendar/fake-calendar";
import { changeProjectTasks } from "../change-project-tasks";
import { deleteTimeEntry } from "../delete-time-entry";
import { listTimeEntries } from "../list-time-entries";
import { startTimer } from "../start-timer";
import { stopTimer } from "../stop-timer";
import { TimeEntryOnInvoice } from "../time-entry-on-invoice";
import { ActivityUnavailable, combinedActivity, NoActivitySourceConnected, type ProviderActivity } from "./activity-source";
import { ActivitySuggestionNotFound, approveActivitySuggestion, ignoreActivitySuggestion, listActivitySuggestions } from "./activity-suggestions";
import { activityMoment, fakeActivitySource, repository } from "./fake-activity-source";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const day = { date: "2026-12-18", timeZone: "Europe/Amsterdam" };
const calendar = fakeCalendar();
const activity = fakeActivitySource();
const sources = { activity, calendar };

async function signUp() {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  return actor;
}

async function projectOf(actor: Actor) {
  const client = await addClient(database, actor, { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" });
  return addProject(database, actor, { clientId: client.id, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" }, startsOn: "2026-12-01" });
}

async function inAnotherWorkspace({ userId, ...actor }: Actor): Promise<Actor> {
  const { workspaceId } = await signUp();
  await inWorkspace(database, workspaceId, (transaction) => transaction.insert(members).values({ workspaceId, userId, role: "member" }));
  return { ...actor, userId, workspaceId, role: "member" };
}

function handledBy(userId: string) {
  return asMemberUser(database, userId, (transaction) => transaction.select().from(handledMoments).where(eq(handledMoments.userId, userId)));
}

function inAmsterdam(time: string, date = day.date) {
  return `${date}T${time}:00+01:00`;
}

function momentsAt(place: string, ...times: string[]) {
  return times.map((time) => activityMoment({ places: [repository(place)], at: inAmsterdam(time) }));
}

function commitsWithAgentAt(place: string, ...times: string[]) {
  return momentsAt(place, ...times).map((moment) => ({ ...moment, madeWithAgent: true }));
}

function meeting(title: string, start: string, end: string) {
  return calendarEvent({ title, startsAt: inAmsterdam(start), endsAt: inAmsterdam(end) });
}

async function shownTo(actor: Actor) {
  const { suggestions } = await listActivitySuggestions(database, actor, sources, day);
  return suggestions.map((suggestion) => {
    if (suggestion.kind === "gap_question") return `gap ${suggestion.start} to ${suggestion.end}`;
    const { place } = suggestion.moments[0]!;
    if (suggestion.kind === "block") return `${suggestion.start} to ${suggestion.end} ${place}`;
    return `how long at ${suggestion.moments.map(({ time }) => time).join(" and ")} ${place}`;
  });
}

describe("activity suggestions", () => {
  it("carry their times, note and moments, each with its time, kind, source, place, title, link and agent mark", async () => {
    const actor = await signUp();
    const commit = activityMoment({ at: inAmsterdam("09:32"), title: "Fix the login", url: "https://github.com/acme/portal/commit/1" });
    const withAgent = activityMoment({ at: inAmsterdam("09:40"), title: "Test the login", madeWithAgent: true });
    const status = activityMoment({
      at: inAmsterdam("10:21"),
      source: "linear",
      kind: "status_change",
      places: [
        { kind: "linear_project", id: "project-1", name: "Portal" },
        { kind: "linear_team", id: "team-1", name: "Engineering" },
      ],
      title: "Login fails",
      url: "https://linear.app/acme/issue/POR-1",
    });
    const comment = activityMoment({ ...status, id: "comment", kind: "comment", at: inAmsterdam("10:44") });
    const pullRequest = activityMoment({ at: inAmsterdam("09:50"), kind: "pull_request_opened", title: "Repair the login", url: "https://github.com/acme/portal/pull/2" });
    activity.connect(actor.userId, [comment, withAgent, pullRequest, status, commit]);

    const { suggestions } = await listActivitySuggestions(database, actor, sources, day);

    expect(suggestions).toEqual([
      {
        id: expect.stringMatching(/^[0-9a-f]{64}$/),
        kind: "block",
        date: "2026-12-18",
        start: "09:15",
        end: "09:50",
        minutes: 35,
        startsAt: "2026-12-18T08:15:00.000Z",
        endsAt: "2026-12-18T08:50:00.000Z",
        note: "Repair the login",
        projectId: null,
        taskId: null,
        places: [{ kind: "repository", id: "acme/portal", name: "acme/portal" }],
        moments: [
          {
            at: "2026-12-18T08:32:00.000Z",
            time: "09:32",
            kind: "commit",
            source: "github",
            agent: null,
            place: "acme/portal",
            title: "Fix the login",
            url: "https://github.com/acme/portal/commit/1",
            madeWithAgent: false,
          },
          expect.objectContaining({ time: "09:40", kind: "commit", title: "Test the login", madeWithAgent: true }),
          expect.objectContaining({ time: "09:50", kind: "pull_request_opened", madeWithAgent: false }),
        ],
      },
      expect.objectContaining({ start: "10:05", end: "10:45", note: "Login fails", moments: [expect.objectContaining({ source: "linear", place: "Portal" }), expect.anything()] }),
    ]);
  });

  it("join moments of the same place up to 45 minutes apart, and start 15 minutes before the first on a grid of 5 minutes", async () => {
    const actor = await signUp();
    activity.connect(actor.userId, [...momentsAt("acme/portal", "09:01", "09:46", "10:32", "10:33"), ...momentsAt("acme/shop", "13:00", "13:45")]);

    expect(await shownTo(actor)).toEqual(["08:45 to 09:50 acme/portal", "10:15 to 10:35 acme/portal", "12:45 to 13:45 acme/shop"]);
  });

  it("start a new block at a change of place, never before the end of the block before it, and ask about one with less than 5 minutes", async () => {
    const actor = await signUp();
    activity.connect(actor.userId, [
      ...momentsAt("acme/portal", "09:30", "10:01"),
      ...momentsAt("northwind/shop", "10:03", "10:04"),
      ...momentsAt("acme/portal", "10:06", "10:20"),
      ...momentsAt("northwind/shop", "10:21"),
      ...momentsAt("acme/portal", "10:22", "10:40"),
    ]);

    expect(await shownTo(actor)).toEqual([
      "09:15 to 10:05 acme/portal",
      "how long at 10:03 and 10:04 northwind/shop",
      "10:05 to 10:20 acme/portal",
      "how long at 10:21 northwind/shop",
      "10:20 to 10:40 acme/portal",
    ]);
  });

  it("leave out moments inside hours with times and suggested events, and stay clear of both", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    await startTimer(database, actor, { projectId: project.id, date: day.date }, new Date(inAmsterdam("10:07")));
    await stopTimer(database, actor, new Date(inAmsterdam("11:00")));
    calendar.connect(actor.userId, [
      meeting("Weekly", "13:00", "14:00"),
      { ...meeting("Declined", "15:00", "16:00"), declined: true },
      { ...meeting("Focus", "15:00", "16:00"), free: true },
      { ...meeting("Holiday", "00:00", "23:00"), allDay: true },
    ]);
    activity.connect(actor.userId, momentsAt("acme/portal", "09:50", "10:06", "10:20", "10:40", "11:04", "11:30", "12:40", "12:58", "13:10", "13:30", "14:10", "14:20", "15:02", "15:20"));

    expect(await shownTo(actor)).toEqual([
      "09:35 to 10:07 acme/portal",
      "11:00 to 11:30 acme/portal",
      "12:25 to 13:00 acme/portal",
      "14:00 to 15:20 acme/portal",
    ]);
  });

  it("use the time of an event again once it is ignored, and only then", async () => {
    const actor = await signUp();
    const weekly = meeting("Weekly", "13:00", "14:00");
    calendar.connect(actor.userId, [weekly]);
    activity.connect(actor.userId, momentsAt("acme/portal", "13:20", "13:40"));

    expect(await shownTo(actor)).toEqual([]);
    await ignoreCalendarSuggestion(database, actor, calendar, { ...day, eventId: weekly.id });

    expect(await shownTo(actor)).toEqual(["13:05 to 13:40 acme/portal"]);
  });

  it("cover the day asked and the 7 days before it, and belong to the day they start on in the user's time zone", async () => {
    const actor = await signUp();
    const moments = [
      ["2026-12-10", "23:50"],
      ["2026-12-11", "00:10"],
      ["2026-12-11", "00:30"],
      ["2026-12-11", "12:00"],
      ["2026-12-11", "12:10"],
      ["2026-12-18", "23:40"],
      ["2026-12-19", "00:10"],
      ["2026-12-19", "12:00"],
      ["2026-12-19", "12:10"],
    ].map(([date, time]) => activityMoment({ at: inAmsterdam(time!, date) }));
    activity.connect(actor.userId, moments);

    const { suggestions } = await listActivitySuggestions(database, actor, sources, day);

    expect(suggestions.map((suggestion) => suggestion.kind === "block" && `${suggestion.date} ${suggestion.start} to ${suggestion.end}`)).toEqual(["2026-12-11 11:45 to 12:10", "2026-12-18 23:25 to 00:10"]);
  });

  it("need no calendar", async () => {
    const actor = await signUp();
    activity.connect(actor.userId, momentsAt("acme/portal", "09:32", "09:58"));

    expect((await listActivitySuggestions(database, actor, { activity, calendar: null }, day)).suggestions).toHaveLength(1);
    expect(await shownTo(actor)).toHaveLength(1);
  });

  it("are refused while the calendar cannot be read, because they could overlap a meeting", async () => {
    const actor = await signUp();
    activity.connect(actor.userId, momentsAt("acme/portal", "09:32", "09:58"));
    const unreachable = { eventsOf: () => Promise.reject(new CalendarUnavailable()) };

    await expect(listActivitySuggestions(database, actor, { activity, calendar: unreachable }, day)).rejects.toThrow(CalendarUnavailable);
  });

  it("are refused without a connected source, and need a calendar date and a time zone", async () => {
    const actor = await signUp();

    await expect(listActivitySuggestions(database, actor, sources, day)).rejects.toThrow(NoActivitySourceConnected);
    expect(await invalidFieldsOf(listActivitySuggestions(database, actor, sources, { date: "18-12-2026", timeZone: "Mars/Olympus" }))).toEqual({
      date: "Give a date such as 2026-12-18.",
      timeZone: "Give a time zone such as Europe/Amsterdam.",
    });
  });

  it("are the user's own: an owner gets nothing of a colleague, and cannot approve or ignore it", async () => {
    const owner = await signUp();
    const project = await projectOf(owner);
    const colleague = await colleagueOf(database, identity, owner);
    activity.connect(owner.userId, []);
    activity.connect(colleague.userId, momentsAt("acme/portal", "09:32", "09:58"));
    const { suggestions: [block] } = await listActivitySuggestions(database, colleague, sources, day);

    expect((await listActivitySuggestions(database, owner, sources, day)).suggestions).toEqual([]);
    await expect(approveActivitySuggestion(database, owner, sources, { ...day, id: block!.id, projectId: project.id })).rejects.toThrow(ActivitySuggestionNotFound);
    await expect(ignoreActivitySuggestion(database, owner, sources, { ...day, id: block!.id })).rejects.toThrow(ActivitySuggestionNotFound);
  });
});

async function withOneBlock() {
  const actor = await signUp();
  const project = await projectOf(actor);
  activity.connect(actor.userId, [
    activityMoment({ at: inAmsterdam("09:32"), title: "Only a commit" }),
    activityMoment({ at: inAmsterdam("09:40"), kind: "issue_opened", title: "Login fails" }),
    activityMoment({ at: inAmsterdam("09:45"), kind: "comment", title: "Login fails" }),
    activityMoment({ at: inAmsterdam("09:50"), kind: "review", title: "Repair the login" }),
    activityMoment({ at: inAmsterdam("09:58"), kind: "pull_request_merged", title: "Third title" }),
  ]);
  const { suggestions: [block] } = await listActivitySuggestions(database, actor, sources, day);
  return { actor, project, approval: { ...day, id: block!.id, projectId: project.id } };
}

describe("a source that cannot be reached", () => {
  const unreachable: ProviderActivity = {
    provider: "github",
    async momentsOf() {
      throw new ActivityUnavailable();
    },
  };

  function answering(...times: string[]): ProviderActivity {
    return { provider: "linear", momentsOf: async () => momentsAt("northwind/shop", ...times) };
  }

  function without(provider: ProviderActivity["provider"]): ProviderActivity {
    return {
      provider,
      async momentsOf() {
        throw new NoActivitySourceConnected();
      },
    };
  }

  it("is named, while the other source still gives suggestions", async () => {
    const actor = await signUp();
    const partly = { activity: combinedActivity([unreachable, answering("09:32", "09:58")]), calendar };

    const { suggestions, unavailableSources } = await listActivitySuggestions(database, actor, partly, day);

    expect(suggestions).toMatchObject([{ places: [{ name: "northwind/shop" }] }]);
    expect(unavailableSources).toEqual(["github"]);
  });

  it("is named when it is the only one connected", async () => {
    const actor = await signUp();
    const failing = { activity: combinedActivity([unreachable, without("linear")]), calendar };

    expect(await listActivitySuggestions(database, actor, failing, day)).toEqual({ suggestions: [], sessionMoments: [], unavailableSources: ["github"] });
  });

  it("is not a source that is not connected", async () => {
    const actor = await signUp();
    const onlyLinear = { activity: combinedActivity([without("github"), answering("09:32", "09:58")]), calendar };
    const nothing = { activity: combinedActivity([without("github"), without("linear")]), calendar };

    expect((await listActivitySuggestions(database, actor, onlyLinear, day)).unavailableSources).toEqual([]);
    await expect(listActivitySuggestions(database, actor, nothing, day)).rejects.toThrow(NoActivitySourceConnected);
  });

  it("is the reason when a suggestion cannot be found to approve or ignore", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    activity.connect(actor.userId, momentsAt("acme/portal", "09:32", "09:58"));
    const { suggestions: [block] } = await listActivitySuggestions(database, actor, sources, day);
    const failing = { activity: combinedActivity([unreachable]), calendar };

    await expect(approveActivitySuggestion(database, actor, failing, { ...day, id: block!.id, projectId: project.id })).rejects.toThrow(ActivityUnavailable);
    await expect(ignoreActivitySuggestion(database, actor, failing, { ...day, id: block!.id })).rejects.toThrow(ActivityUnavailable);
  });
});

describe("approving a block", () => {
  it("adds an hour with source activity, the block's times and the titles of the first two issues or pull requests as note", async () => {
    const { actor, project, approval } = await withOneBlock();

    const entry = await approveActivitySuggestion(database, actor, sources, approval);

    expect(entry).toMatchObject({
      date: "2026-12-18",
      durationMinutes: 45,
      startsAt: "2026-12-18T08:15:00.000Z",
      note: "Login fails, Repair the login",
      source: "activity",
      sourceApp: null,
      project: { id: project.id },
      hourlyRate: { amount: 9550, currency: "EUR" },
    });
    expect((await listTimeEntries(database, actor))[0]!.entries).toEqual([entry]);
    expect((await listActivitySuggestions(database, actor, sources, day)).suggestions).toEqual([]);
  });

  it("takes another task, times and note", async () => {
    const { actor, project, approval } = await withOneBlock();
    const development = await addTask(database, actor, { name: "Development", billable: true });
    await changeProjectTasks(database, actor, project.id, [development.id]);

    const entry = await approveActivitySuggestion(database, actor, sources, { ...approval, taskId: development.id, start: "09:00", end: "10:30", note: "The login" });

    expect(entry).toMatchObject({ durationMinutes: 90, startsAt: "2026-12-18T08:00:00.000Z", note: "The login", task: { id: development.id } });
  });

  it("follows the rules of adding an hour, and keeps the suggestion when it is refused", async () => {
    const { actor, approval } = await withOneBlock();

    expect(await invalidFieldsOf(approveActivitySuggestion(database, actor, sources, { ...approval, projectId: "" }))).toEqual({ projectId: "A time entry needs a project." });
    expect(await invalidFieldsOf(approveActivitySuggestion(database, actor, sources, { ...approval, start: "15:00", end: "14:00" }))).toEqual({
      end: "The end must be later than the start.",
    });
    expect((await listActivitySuggestions(database, actor, sources, day)).suggestions).toHaveLength(1);
  });

  it("gives an hour that locks once it is invoiced", async () => {
    const { actor, project, approval } = await withOneBlock();
    const entry = await approveActivitySuggestion(database, actor, sources, approval);
    await createDraftInvoice(database, actor, { clientId: project.client.id, from: "2026-12-01", to: "2026-12-31" });

    await expect(deleteTimeEntry(database, actor, entry.id)).rejects.toThrow(TimeEntryOnInvoice);
  });

  it("happens once, even when asked twice at the same moment", async () => {
    const { actor, approval } = await withOneBlock();

    const outcomes = await Promise.allSettled([approveActivitySuggestion(database, actor, sources, approval), approveActivitySuggestion(database, actor, sources, approval)]);

    expect(outcomes.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await listTimeEntries(database, actor))[0]!.entries).toHaveLength(1);
  });

  it("is refused once the block changed since it was listed", async () => {
    const { actor, approval } = await withOneBlock();
    calendar.connect(actor.userId, [meeting("Standup", "09:00", "09:30")]);

    await expect(approveActivitySuggestion(database, actor, sources, approval)).rejects.toThrow(ActivitySuggestionNotFound);
  });
});

describe("handled moments", () => {
  it("are not suggested again in another workspace of the user", async () => {
    const { actor, approval } = await withOneBlock();
    const elsewhere = await inAnotherWorkspace(actor);
    expect((await listActivitySuggestions(database, elsewhere, sources, day)).suggestions).toHaveLength(1);

    await approveActivitySuggestion(database, actor, sources, approval);

    expect((await listActivitySuggestions(database, elsewhere, sources, day)).suggestions).toEqual([]);
  });

  it("come from ignoring too, which adds no hour and leaves the other blocks as they were", async () => {
    const actor = await signUp();
    activity.connect(actor.userId, [...momentsAt("acme/portal", "10:00", "10:10", "10:40", "10:50"), ...momentsAt("northwind/shop", "10:20", "10:22")]);
    const { suggestions: [, middle] } = await listActivitySuggestions(database, actor, sources, day);

    await ignoreActivitySuggestion(database, actor, sources, { ...day, id: middle!.id });

    expect(await shownTo(actor)).toEqual(["09:45 to 10:10 acme/portal", "10:25 to 10:50 acme/portal"]);
    expect(await listTimeEntries(database, actor)).toEqual([]);
    await expect(ignoreActivitySuggestion(database, actor, sources, { ...day, id: middle!.id })).rejects.toThrow(ActivitySuggestionNotFound);
  });

  it("are stored without anything readable of the activity, and are visible to the user alone", async () => {
    const { actor, approval } = await withOneBlock();
    const colleague = await colleagueOf(database, identity, actor);
    await ignoreActivitySuggestion(database, actor, sources, approval);

    const stored = await handledBy(actor.userId);

    expect(stored).toHaveLength(5);
    for (const row of stored) expect(row).toEqual({ userId: actor.userId, momentKey: expect.stringMatching(/^[0-9a-f]{64}$/), createdAt: expect.any(Date) });
    expect(await asMemberUser(database, colleague.userId, (transaction) => transaction.select().from(handledMoments))).toEqual([]);
  });
});

async function listedMoments(actor: Actor) {
  const { suggestions } = await listActivitySuggestions(database, actor, sources, day);
  return suggestions.map((suggestion) => (suggestion.kind === "gap_question" ? [] : suggestion.moments.map(({ time, madeWithAgent }) => (madeWithAgent ? `${time} with an agent` : time))));
}

describe("a commit made with a coding agent", () => {
  it("makes no block and no moment question, alone or together with others", async () => {
    const actor = await signUp();
    activity.connect(actor.userId, commitsWithAgentAt("acme/portal", "09:32"));
    expect(await shownTo(actor)).toEqual([]);

    activity.connect(actor.userId, commitsWithAgentAt("acme/portal", "09:32", "09:40", "09:58", "14:00"));
    expect(await shownTo(actor)).toEqual([]);
  });

  it("does not make a block of a single moment of the user's own", async () => {
    const actor = await signUp();
    activity.connect(actor.userId, [...momentsAt("acme/portal", "09:40"), ...commitsWithAgentAt("acme/portal", "09:32", "09:50")]);

    expect(await shownTo(actor)).toEqual(["how long at 09:40 acme/portal"]);
    expect(await listedMoments(actor)).toEqual([["09:40"]]);
  });

  it("does not join two moments of the user's own that are more than 45 minutes apart", async () => {
    const actor = await signUp();
    activity.connect(actor.userId, [...momentsAt("acme/portal", "09:30", "10:30"), ...commitsWithAgentAt("acme/portal", "10:00")]);

    expect(await shownTo(actor)).toEqual(["how long at 09:30 acme/portal", "how long at 10:30 acme/portal"]);
  });

  it("does not split two moments of the user's own when it is from another place, and is not shown there", async () => {
    const actor = await signUp();
    activity.connect(actor.userId, [...momentsAt("acme/portal", "09:30", "10:00"), ...commitsWithAgentAt("northwind/shop", "09:40", "09:45")]);

    expect(await shownTo(actor)).toEqual(["09:15 to 10:00 acme/portal"]);
    expect(await listedMoments(actor)).toEqual([["09:30", "10:00"]]);
  });

  it("is listed under a block from the same place when it falls inside its time, and does not move its start or end", async () => {
    const actor = await signUp();
    activity.connect(actor.userId, [
      ...momentsAt("acme/portal", "09:30", "09:58"),
      ...commitsWithAgentAt("acme/portal", "09:10", "09:15", "09:40", "10:00", "10:01"),
    ]);

    expect(await shownTo(actor)).toEqual(["09:15 to 10:00 acme/portal"]);
    expect(await listedMoments(actor)).toEqual([["09:15 with an agent", "09:30", "09:40 with an agent", "09:58", "10:00 with an agent"]]);
  });

  it("leaves the suggestion the same to approve when it arrives after the suggestion was listed", async () => {
    const actor = await signUp();
    const project = await projectOf(actor);
    const own = momentsAt("acme/portal", "09:30", "10:00");
    activity.connect(actor.userId, own);
    const { suggestions: [block] } = await listActivitySuggestions(database, actor, sources, day);
    activity.connect(actor.userId, [...own, ...commitsWithAgentAt("acme/portal", "09:40")]);

    await approveActivitySuggestion(database, actor, sources, { ...day, id: block!.id, projectId: project.id });

    expect(await shownTo(actor)).toEqual([]);
    expect(await handledBy(actor.userId)).toHaveLength(2);
  });
});

async function withOneMoment(moment: Partial<Parameters<typeof activityMoment>[0]> = {}) {
  const actor = await signUp();
  const project = await projectOf(actor);
  activity.connect(actor.userId, [activityMoment({ at: inAmsterdam("21:40"), kind: "review", title: "Repair the login", ...moment })]);
  const { suggestions: [question] } = await listActivitySuggestions(database, actor, sources, day);
  return { actor, project, question: question!, answer: { ...day, id: question!.id, projectId: project.id } };
}

describe("a moment question", () => {
  it("carries its moment and no times", async () => {
    const { question } = await withOneMoment();

    expect(question).toEqual({
      id: expect.stringMatching(/^[0-9a-f]{64}$/),
      kind: "moment_question",
      date: "2026-12-18",
      note: "Repair the login",
      projectId: null,
      taskId: null,
      places: [{ kind: "repository", id: "acme/portal", name: "acme/portal" }],
      moments: [expect.objectContaining({ at: "2026-12-18T20:40:00.000Z", time: "21:40", kind: "review", title: "Repair the login" })],
    });
  });

  it("becomes an hour with times when it is answered with a start and an end", async () => {
    const { actor, project, answer } = await withOneMoment();

    const entry = await approveActivitySuggestion(database, actor, sources, { ...answer, start: "20:30", end: "21:45" });

    expect(entry).toMatchObject({
      date: "2026-12-18",
      durationMinutes: 75,
      startsAt: "2026-12-18T19:30:00.000Z",
      note: "Repair the login",
      source: "activity",
      project: { id: project.id },
    });
    expect(await shownTo(actor)).toEqual([]);
  });

  it("becomes an hour without times when it is answered with a duration", async () => {
    const { actor, answer } = await withOneMoment({ kind: "commit" });

    const entry = await approveActivitySuggestion(database, actor, sources, { ...answer, duration: "0:50", note: "The login" });

    expect(entry).toMatchObject({ date: "2026-12-18", durationMinutes: 50, startsAt: null, note: "The login", source: "activity" });
    expect(await shownTo(actor)).toEqual([]);
  });

  it("needs either a duration or a start and an end, and stays a question when the answer is refused", async () => {
    const { actor, answer } = await withOneMoment();
    const problemsOf = (given: object) => invalidFieldsOf(approveActivitySuggestion(database, actor, sources, { ...answer, ...given }));

    expect(await problemsOf({})).toEqual({ duration: "Give a duration, or a start and an end such as 09:00 and 10:30." });
    expect(await problemsOf({ duration: "1:00", start: "20:00", end: "21:00" })).toEqual({ duration: "Give either a duration or a start and an end, not both." });
    expect(await problemsOf({ duration: "0" })).toEqual({ duration: "A duration must be more than zero." });
    expect(await problemsOf({ start: "21:00", end: "20:00" })).toEqual({ end: "The end must be later than the start." });
    expect(await shownTo(actor)).toEqual(["how long at 21:40 acme/portal"]);
  });

  it("marks its moment as handled when it is ignored, and adds no hour", async () => {
    const { actor, question } = await withOneMoment();

    await ignoreActivitySuggestion(database, actor, sources, { ...day, id: question.id });

    expect(await shownTo(actor)).toEqual([]);
    expect(await handledBy(actor.userId)).toHaveLength(1);
    expect(await listTimeEntries(database, actor)).toEqual([]);
  });

  it("is not asked about a moment that an hour with times covers", async () => {
    const { actor, project } = await withOneMoment();
    await startTimer(database, actor, { projectId: project.id, date: day.date }, new Date(inAmsterdam("21:30")));
    await stopTimer(database, actor, new Date(inAmsterdam("22:00")));

    expect(await shownTo(actor)).toEqual([]);
  });
});

describe("a duration", () => {
  it("is refused for a block, which has times", async () => {
    const { actor, approval } = await withOneBlock();

    expect(await invalidFieldsOf(approveActivitySuggestion(database, actor, sources, { ...approval, duration: "1:00" }))).toEqual({
      duration: "This suggestion has times. Give a start and an end to change them.",
    });
  });
});
