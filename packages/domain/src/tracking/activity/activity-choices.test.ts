import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, enterMemberUser, inWorkspace, sql } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { sessionHeaders, testIdentityOptions } from "../../../test/identity";
import { invalidFieldsOf } from "../../../test/invalid-input";
import { colleagueOf } from "../../../test/members";
import { createIdentity, type Actor } from "../../identity/identity";
import { addClient } from "../add-client";
import { addProject } from "../add-project";
import { addTask } from "../add-task";
import { archiveTask } from "../archive-task";
import { approveAllSuggestions } from "../approve-all-suggestions";
import { approveCalendarSuggestion, listCalendarSuggestions } from "../calendar/calendar-suggestions";
import { calendarEvent, fakeCalendar } from "../calendar/fake-calendar";
import { changeProjectTasks } from "../change-project-tasks";
import { deleteTask } from "../delete-task";
import { deleteTimeEntry } from "../delete-time-entry";
import { listTimeEntries } from "../list-time-entries";
import { listNeverSuggestedPlaces, suggestPlaceAgain } from "./activity-choices";
import { ActivityUnavailable, combinedActivity, NoActivitySourceConnected, type ActivityPlace } from "./activity-source";
import { ActivitySuggestionNotFound, approveActivitySuggestion, listActivitySuggestions, neverSuggestActivityFrom, type ActivitySuggestion } from "./activity-suggestions";
import { activityMoment, fakeActivitySource, repository } from "./fake-activity-source";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const day = { date: "2026-12-18", timeZone: "Europe/Amsterdam" };
const calendar = fakeCalendar();
const activity = fakeActivitySource();
const sources = { activity, calendar };

const portal = repository("acme/portal");
const website = repository("acme/website");
const shop = repository("northwind/shop");
const roadmap: ActivityPlace = { kind: "linear_project", id: "project-1", name: "Roadmap" };
const engineering: ActivityPlace = { kind: "linear_team", id: "team-1", name: "Engineering" };

async function signUp() {
  const { actor, sessionCookies } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  return { actor, headers: sessionHeaders(sessionCookies) };
}

async function projectsOf(actor: Actor) {
  const client = await addClient(database, actor, { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" });
  const project = (name: string) =>
    addProject(database, actor, { clientId: client.id, name, hourlyRate: { amount: 9550, currency: "EUR" }, startsOn: "2026-12-01" });
  return { acme: await project("Acme"), intranet: await project("Intranet") };
}

async function withProjects() {
  const { actor, headers } = await signUp();
  return { actor, headers, ...(await projectsOf(actor)) };
}

function momentsIn(places: [ActivityPlace, ...ActivityPlace[]], date: string, ...times: string[]) {
  return times.map((time) => activityMoment({ places, at: `${date}T${time}:00+01:00` }));
}

function meeting(title: string, start: string, end: string) {
  return calendarEvent({ title, startsAt: `${day.date}T${start}:00+01:00`, endsAt: `${day.date}T${end}:00+01:00` });
}

async function suggestionsOf(actor: Actor) {
  return (await listActivitySuggestions(database, actor, sources, day)).suggestions;
}

function placesOf(suggestion: ActivitySuggestion) {
  return suggestion.kind === "gap_question" ? [] : suggestion.places;
}

async function shownTo(actor: Actor) {
  return (await suggestionsOf(actor)).map((suggestion) => [
    suggestion.kind === "block" ? `${suggestion.start} to ${suggestion.end}` : "question",
    placesOf(suggestion).map(({ name }) => name).join(", "),
    suggestion.projectId,
  ]);
}

async function approveFirst(actor: Actor, projectId: string, taskId: string | null = null) {
  const [first] = await suggestionsOf(actor);
  return approveActivitySuggestion(database, actor, sources, { ...day, id: first!.id, projectId, taskId });
}

async function neverSuggestFirst(actor: Actor, place: ActivityPlace) {
  const [first] = await suggestionsOf(actor);
  await neverSuggestActivityFrom(database, actor, sources, { ...day, id: first!.id, place });
}

function storedChoices(actor: Actor) {
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    await enterMemberUser(transaction, actor.userId);
    return transaction.execute(sql`select place_name, project_id, task_id from activity_choices order by place_name`);
  });
}

describe("where a block goes", () => {
  it("is the project and task last approved for its place", async () => {
    const { actor, acme, intranet } = await withProjects();
    const development = await addTask(database, actor, { name: "Development", billable: true });
    await changeProjectTasks(database, actor, acme.id, [development.id]);
    activity.connect(actor.userId, [
      ...momentsIn([portal], "2026-12-15", "10:00", "10:20"),
      ...momentsIn([portal], "2026-12-16", "10:00", "10:20"),
      ...momentsIn([portal], "2026-12-17", "10:00", "10:20"),
      ...momentsIn([shop], "2026-12-18", "10:00", "10:20"),
    ]);
    expect((await suggestionsOf(actor)).map(({ projectId }) => projectId)).toEqual([null, null, null, null]);

    await approveFirst(actor, intranet.id);
    expect((await suggestionsOf(actor)).map(({ projectId, taskId }) => [projectId, taskId])).toEqual([
      [intranet.id, null],
      [intranet.id, null],
      [null, null],
    ]);

    await approveFirst(actor, acme.id, development.id);
    expect((await suggestionsOf(actor)).map(({ projectId, taskId }) => [projectId, taskId])).toEqual([
      [acme.id, development.id],
      [null, null],
    ]);
  });

  it("joins moments of two places that go to the same project, and keeps a place without a choice by itself", async () => {
    const { actor, acme } = await withProjects();
    activity.connect(actor.userId, [
      ...momentsIn([portal], "2026-12-15", "10:00", "10:20"),
      ...momentsIn([website], "2026-12-16", "10:00", "10:20"),
      ...momentsIn([portal], "2026-12-18", "10:00", "10:30"),
      ...momentsIn([website], "2026-12-18", "10:20", "10:40"),
      ...momentsIn([shop], "2026-12-18", "10:50", "11:10"),
    ]);

    await approveFirst(actor, acme.id);
    await approveFirst(actor, acme.id);

    expect(await shownTo(actor)).toEqual([
      ["09:45 to 10:40", "acme/portal, acme/website", acme.id],
      ["10:40 to 11:10", "northwind/shop", null],
    ]);
  });

  it("goes by the first place of a moment that has a choice: its Linear project, and then its team", async () => {
    const { actor, acme, intranet } = await withProjects();
    activity.connect(actor.userId, [
      ...momentsIn([engineering], "2026-12-15", "10:00", "10:20"),
      ...momentsIn([roadmap, engineering], "2026-12-16", "10:00", "10:20"),
      ...momentsIn([roadmap, engineering], "2026-12-17", "10:00", "10:20"),
      ...momentsIn([engineering], "2026-12-18", "10:00", "10:20"),
    ]);

    await approveFirst(actor, acme.id);
    expect((await suggestionsOf(actor)).map(({ projectId }) => projectId)).toEqual([acme.id, acme.id, acme.id]);

    await approveFirst(actor, intranet.id);
    expect((await suggestionsOf(actor)).map(({ projectId }) => projectId)).toEqual([intranet.id, acme.id]);
  });

  it("is remembered for every place in the block, and keeps the task of each when the block is approved as suggested", async () => {
    const { actor, acme, intranet } = await withProjects();
    const [development, design] = [await addTask(database, actor, { name: "Development", billable: true }), await addTask(database, actor, { name: "Design", billable: true })];
    await changeProjectTasks(database, actor, acme.id, [development.id, design.id]);
    const both = (date: string) => [...momentsIn([portal], date, "10:00"), ...momentsIn([website], date, "10:20")];
    activity.connect(actor.userId, [
      ...momentsIn([portal], "2026-12-14", "10:00", "10:20"),
      ...momentsIn([website], "2026-12-15", "10:00", "10:20"),
      ...both("2026-12-16"),
      ...both("2026-12-17"),
    ]);
    await approveFirst(actor, acme.id, development.id);
    await approveFirst(actor, acme.id, design.id);
    expect((await suggestionsOf(actor))[0]).toMatchObject({ projectId: acme.id, taskId: null });

    await approveFirst(actor, acme.id);
    expect(await storedChoices(actor)).toEqual([
      { place_name: "acme/portal", project_id: acme.id, task_id: development.id },
      { place_name: "acme/website", project_id: acme.id, task_id: design.id },
    ]);

    await approveFirst(actor, intranet.id);
    expect(await storedChoices(actor)).toEqual([
      { place_name: "acme/portal", project_id: intranet.id, task_id: null },
      { place_name: "acme/website", project_id: intranet.id, task_id: null },
    ]);
  });

  it("keeps the project without its task once that task is archived or deleted", async () => {
    const { actor, acme } = await withProjects();
    const development = await addTask(database, actor, { name: "Development", billable: true });
    await changeProjectTasks(database, actor, acme.id, [development.id]);
    activity.connect(actor.userId, [...momentsIn([portal], "2026-12-17", "10:00", "10:20"), ...momentsIn([portal], "2026-12-18", "10:00", "10:20")]);
    const entry = await approveFirst(actor, acme.id, development.id);

    await archiveTask(database, actor, development.id);
    expect(await suggestionsOf(actor)).toEqual([expect.objectContaining({ projectId: acme.id, taskId: null })]);

    await deleteTimeEntry(database, actor, entry.id);
    await deleteTask(database, actor, development.id);
    expect(await suggestionsOf(actor)).toEqual([expect.objectContaining({ projectId: acme.id, taskId: null })]);
  });

  it("applies to this workspace and this user alone", async () => {
    const { actor, headers, acme } = await withProjects();
    const elsewhere = await identity.createWorkspace(headers, { name: "Side business" });
    const colleague = await colleagueOf(database, identity, actor);
    const moments = [...momentsIn([portal], "2026-12-17", "10:00", "10:20"), ...momentsIn([portal], "2026-12-18", "10:00", "10:20")];
    activity.connect(actor.userId, moments);
    activity.connect(colleague.userId, moments);

    await approveFirst(actor, acme.id);

    expect((await suggestionsOf(actor)).map(({ projectId }) => projectId)).toEqual([acme.id]);
    expect((await suggestionsOf(elsewhere)).map(({ projectId }) => projectId)).toEqual([null]);
    expect((await suggestionsOf(colleague)).map(({ projectId }) => projectId)).toEqual([null, null]);
    expect(await storedChoices(colleague)).toEqual([]);
  });
});

describe("where a moment question goes", () => {
  it("is the project and task chosen for its place, and the answer is remembered for the next one", async () => {
    const { actor, acme, intranet } = await withProjects();
    const development = await addTask(database, actor, { name: "Development", billable: true });
    await changeProjectTasks(database, actor, acme.id, [development.id]);
    activity.connect(actor.userId, [
      ...momentsIn([portal], "2026-12-16", "10:00"),
      ...momentsIn([portal], "2026-12-17", "10:00"),
      ...momentsIn([portal], "2026-12-18", "10:00"),
    ]);
    const answerFirst = async (projectId: string, taskId: string | null) => {
      const [first] = await suggestionsOf(actor);
      return approveActivitySuggestion(database, actor, sources, { ...day, id: first!.id, projectId, taskId, duration: "0:30" });
    };

    await answerFirst(acme.id, development.id);
    expect((await suggestionsOf(actor)).map(({ kind, projectId, taskId }) => [kind, projectId, taskId])).toEqual([
      ["moment_question", acme.id, development.id],
      ["moment_question", acme.id, development.id],
    ]);

    await answerFirst(intranet.id, null);
    expect((await suggestionsOf(actor)).map(({ projectId, taskId }) => [projectId, taskId])).toEqual([[intranet.id, null]]);
  });
});

describe("a place that is never suggested", () => {
  it("is dropped before grouping, listed by name and suggested again when the user undoes it", async () => {
    const { actor } = await signUp();
    activity.connect(actor.userId, [
      ...momentsIn([shop], "2026-12-18", "09:00", "09:10"),
      ...momentsIn([portal], "2026-12-18", "10:00", "10:20"),
      ...momentsIn([shop], "2026-12-18", "10:25", "10:26"),
      ...momentsIn([portal], "2026-12-18", "10:30", "10:40"),
    ]);

    await neverSuggestFirst(actor, shop);

    expect(await shownTo(actor)).toEqual([["09:45 to 10:40", "acme/portal", null]]);
    expect(await listNeverSuggestedPlaces(database, actor)).toEqual([shop]);
    expect(await listTimeEntries(database, actor)).toEqual([]);

    await suggestPlaceAgain(database, actor, shop);

    expect(await listNeverSuggestedPlaces(database, actor)).toEqual([]);
    expect((await shownTo(actor)).map(([, name]) => name)).toEqual(["northwind/shop", "acme/portal", "northwind/shop", "acme/portal"]);
  });

  it("can be a Linear team, while a project in it that has a choice is still suggested", async () => {
    const { actor, acme } = await withProjects();
    const support: ActivityPlace = { kind: "linear_project", id: "project-2", name: "Support" };
    activity.connect(actor.userId, [
      ...momentsIn([roadmap, engineering], "2026-12-15", "10:00", "10:20"),
      ...momentsIn([engineering], "2026-12-16", "10:00", "10:20"),
      ...momentsIn([support, engineering], "2026-12-17", "10:00", "10:20"),
      ...momentsIn([roadmap, engineering], "2026-12-18", "10:00", "10:20"),
    ]);
    await approveFirst(actor, acme.id);

    await neverSuggestFirst(actor, engineering);

    expect(await shownTo(actor)).toEqual([["09:45 to 10:20", "Roadmap", acme.id]]);
  });

  it("can be the Linear team of a block whose issues are all in a project without a choice", async () => {
    const { actor, acme } = await withProjects();
    const support: ActivityPlace = { kind: "linear_project", id: "project-2", name: "Support" };
    activity.connect(actor.userId, [
      ...momentsIn([roadmap, engineering], "2026-12-15", "10:00", "10:20"),
      ...momentsIn([support, engineering], "2026-12-16", "10:00", "10:20"),
      ...momentsIn([roadmap, engineering], "2026-12-17", "10:00", "10:20"),
    ]);
    await approveFirst(actor, acme.id);
    expect((await suggestionsOf(actor)).map(placesOf)).toEqual([[support, engineering], [roadmap]]);

    await neverSuggestFirst(actor, engineering);

    expect(await shownTo(actor)).toEqual([["09:45 to 10:20", "Roadmap", acme.id]]);
    expect(await listNeverSuggestedPlaces(database, actor)).toEqual([engineering]);
  });

  it("replaces the project chosen before, and undoing it leaves another place's choice alone", async () => {
    const { actor, acme } = await withProjects();
    activity.connect(actor.userId, [
      ...momentsIn([portal], "2026-12-16", "10:00", "10:20"),
      ...momentsIn([portal], "2026-12-17", "10:00", "10:20"),
      ...momentsIn([website], "2026-12-18", "10:00", "10:20"),
    ]);
    await approveFirst(actor, acme.id);
    await neverSuggestFirst(actor, portal);
    await approveFirst(actor, acme.id);

    await suggestPlaceAgain(database, actor, website);
    await suggestPlaceAgain(database, actor, portal);

    expect(await shownTo(actor)).toEqual([["09:45 to 10:20", "acme/portal", null]]);
    expect(await storedChoices(actor)).toEqual([{ place_name: "acme/website", project_id: acme.id, task_id: null }]);
  });

  it("is the same repository whatever the case it is written in", async () => {
    const { actor, acme } = await withProjects();
    activity.connect(actor.userId, [
      ...momentsIn([portal], "2026-12-17", "10:00", "10:20"),
      ...momentsIn([repository("Acme/Portal")], "2026-12-18", "10:00", "10:20"),
    ]);
    await approveFirst(actor, acme.id);
    expect((await suggestionsOf(actor)).map(({ projectId }) => projectId)).toEqual([acme.id]);

    await neverSuggestFirst(actor, portal);
    expect(await suggestionsOf(actor)).toEqual([]);

    await suggestPlaceAgain(database, actor, portal);
    expect(await listNeverSuggestedPlaces(database, actor)).toEqual([]);
    expect(await suggestionsOf(actor)).toHaveLength(1);
  });

  it("belongs to one workspace and one user, and is a place of a block that is still suggested", async () => {
    const { actor, headers } = await signUp();
    const elsewhere = await identity.createWorkspace(headers, { name: "Side business" });
    const colleague = await colleagueOf(database, identity, actor);
    activity.connect(actor.userId, momentsIn([portal], "2026-12-18", "10:00", "10:20"));
    const [block] = await suggestionsOf(actor);

    expect(await invalidFieldsOf(neverSuggestActivityFrom(database, actor, sources, { ...day, id: block!.id, place: shop }))).toEqual({
      place: "Choose a place of this suggestion.",
    });
    await neverSuggestFirst(actor, portal);

    await expect(neverSuggestActivityFrom(database, actor, sources, { ...day, id: block!.id, place: portal })).rejects.toThrow(ActivitySuggestionNotFound);
    expect(await suggestionsOf(elsewhere)).toHaveLength(1);
    expect(await listNeverSuggestedPlaces(database, elsewhere)).toEqual([]);
    expect(await listNeverSuggestedPlaces(database, colleague)).toEqual([]);
  });
});

describe("approving all suggestions of a day", () => {
  it("approves the calendar suggestions and the blocks of that day that have a project, and never a moment question", async () => {
    const { actor, acme, intranet } = await withProjects();
    const [standup, weekly, lunch] = [meeting("Standup", "09:00", "09:15"), meeting("Standup", "11:00", "11:30"), meeting("Lunch", "12:00", "13:00")];
    calendar.connect(actor.userId, [standup, weekly, lunch]);
    activity.connect(actor.userId, [
      ...momentsIn([portal], "2026-12-16", "10:00", "10:20"),
      ...momentsIn([portal], "2026-12-17", "10:00", "10:20"),
      ...momentsIn([portal], "2026-12-18", "10:00", "10:20", "16:00"),
      ...momentsIn([shop], "2026-12-18", "14:00", "14:20"),
    ]);
    await approveCalendarSuggestion(database, actor, calendar, { ...day, eventId: standup.id, projectId: acme.id });
    await approveFirst(actor, intranet.id);

    const approved = await approveAllSuggestions(database, actor, sources, day);

    expect(approved.map(({ startsAt, source, project }) => [startsAt, source, project.id])).toEqual([
      ["2026-12-18T08:45:00.000Z", "activity", intranet.id],
      ["2026-12-18T10:00:00.000Z", "calendar", acme.id],
    ]);
    expect((await listCalendarSuggestions(database, actor, calendar, day)).map(({ title }) => title)).toEqual(["Lunch"]);
    expect((await suggestionsOf(actor)).map((suggestion) => [suggestion.kind, suggestion.date, placesOf(suggestion)[0]!.name, suggestion.projectId])).toEqual([
      ["block", "2026-12-17", "acme/portal", intranet.id],
      ["block", "2026-12-18", "northwind/shop", null],
      ["moment_question", "2026-12-18", "acme/portal", intranet.id],
    ]);
    expect(await approveAllSuggestions(database, actor, sources, day)).toEqual([]);
  });

  it("works with only a calendar or only activity, and is refused with neither", async () => {
    const { actor, acme } = await withProjects();
    activity.connect(actor.userId, [...momentsIn([portal], "2026-12-17", "10:00", "10:20"), ...momentsIn([portal], "2026-12-18", "10:00", "10:20")]);
    await approveFirst(actor, acme.id);
    expect(await approveAllSuggestions(database, actor, sources, day)).toHaveLength(1);

    const other = await withProjects();
    const [first, second] = [meeting("Weekly", "09:00", "10:00"), meeting("Weekly", "11:00", "12:00")];
    calendar.connect(other.actor.userId, [first, second]);
    await approveCalendarSuggestion(database, other.actor, calendar, { ...day, eventId: first.id, projectId: other.acme.id });
    expect(await approveAllSuggestions(database, other.actor, { activity: null, calendar }, day)).toHaveLength(1);

    const { actor: unconnected } = await signUp();
    await expect(approveAllSuggestions(database, unconnected, sources, day)).rejects.toThrow(NoActivitySourceConnected);
  });

  it("approves the calendar suggestions while activity cannot be reached", async () => {
    const { actor, acme } = await withProjects();
    const [first, second] = [meeting("Weekly", "09:00", "10:00"), meeting("Weekly", "11:00", "12:00")];
    calendar.connect(actor.userId, [first, second]);
    await approveCalendarSuggestion(database, actor, calendar, { ...day, eventId: first.id, projectId: acme.id });
    const unreachable = combinedActivity([{ provider: "github", momentsOf: () => Promise.reject(new ActivityUnavailable()) }]);

    expect(await approveAllSuggestions(database, actor, { activity: unreachable, calendar }, day)).toHaveLength(1);
  });
});
