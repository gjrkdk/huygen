import { randomUUID } from "node:crypto";
import { activityChoices, closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../../test/identity";
import { createIdentity, type Actor } from "../../identity/identity";
import { addClient } from "../add-client";
import { addProject } from "../add-project";
import { machineOfToken, reportAgentEvent, type AgentEvent, type AgentPlace } from "../agent/agent-events";
import { addMachine, changeMachine, revokeMachine } from "../agent/machines";
import { approveAllSuggestions } from "../approve-all-suggestions";
import { calendarEvent, fakeCalendar } from "../calendar/fake-calendar";
import { asUser } from "../suggestion";
import { listNeverSuggestedPlaces, suggestPlaceAgain } from "./activity-choices";
import { ActivityUnavailable, combinedActivity, NoActivitySourceConnected } from "./activity-source";
import { approveActivitySuggestion, ignoreActivitySuggestion, listActivitySuggestions, neverSuggestActivityFrom, type ActivitySources } from "./activity-suggestions";
import { activityMoment, fakeActivitySource, repository } from "./fake-activity-source";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const day = { date: "2026-12-18", timeZone: "Europe/Amsterdam" };
const calendar = fakeCalendar();
const activity = fakeActivitySource();
const sources: ActivitySources = { activity, calendar };
const portal: AgentPlace = { kind: "repository", id: "acme/portal", name: "acme/portal" };
const shop: AgentPlace = { kind: "repository", id: "northwind/shop", name: "northwind/shop" };
const notes: AgentPlace = { kind: "folder", id: "notes", name: "notes" };

function inAmsterdam(time: string, date = day.date) {
  return `${date}T${time}:00+01:00`;
}

async function withMachine({ typesPrompts = true } = {}) {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  return { actor, ...(await addMachine(database, actor, { name: "Laptop", typesPrompts })) };
}

async function projectOf(actor: Actor) {
  const client = await addClient(database, actor, { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" });
  return addProject(database, actor, { clientId: client.id, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" }, startsOn: "2026-12-01" });
}

async function report(token: string, time: string, event: Partial<AgentEvent> = {}) {
  const at = new Date(inAmsterdam(time));
  const machine = await machineOfToken(database, token);
  await reportAgentEvent(database, machine, { agent: "Claude Code", sessionId: "session-1", kind: "prompt", at, place: portal, branch: "main", ...event }, at);
}

async function prompts(token: string, times: string[], event: Partial<AgentEvent> = {}) {
  for (const time of times) await report(token, time, event);
}

async function suggestedTo(actor: Actor, from = sources) {
  return (await listActivitySuggestions(database, actor, from, day)).suggestions;
}

async function shownTo(actor: Actor, from = sources) {
  return (await suggestedTo(actor, from)).map((suggestion) => {
    if (suggestion.kind === "gap_question") return `gap ${suggestion.start} to ${suggestion.end}`;
    const moments = suggestion.moments.map(({ time, kind }) => `${time} ${kind}`).join(", ");
    return suggestion.kind === "block" ? `${suggestion.start} to ${suggestion.end}: ${moments}` : `how long: ${moments}`;
  });
}

describe("prompts on a machine where the user types them", () => {
  it("become a block at the same repository, each with its time, agent, place and branch and no link", async () => {
    const { actor, token } = await withMachine();
    await report(token, "09:00", { kind: "session_start" });
    await prompts(token, ["09:32", "09:58"], { branch: "repair-login" });
    await report(token, "10:20", { kind: "stop" });

    expect(await suggestedTo(actor)).toEqual([
      {
        id: expect.stringMatching(/^[0-9a-f]{64}$/),
        kind: "block",
        date: "2026-12-18",
        start: "09:15",
        end: "10:00",
        minutes: 45,
        startsAt: "2026-12-18T08:15:00.000Z",
        endsAt: "2026-12-18T09:00:00.000Z",
        note: "repair-login",
        projectId: null,
        taskId: null,
        places: [portal],
        moments: [
          {
            at: "2026-12-18T08:32:00.000Z",
            time: "09:32",
            kind: "prompt",
            source: "agent",
            agent: "Claude Code",
            place: "acme/portal",
            title: "repair-login",
            url: null,
            madeWithAgent: false,
          },
          expect.objectContaining({ time: "09:58", kind: "prompt" }),
        ],
      },
    ]);
  });

  it("become a moment question when there is only one, named after the branch, or without a name in a folder without one", async () => {
    const { actor, token } = await withMachine();
    await report(token, "09:32");
    await report(token, "14:00", { place: notes, branch: null });

    expect(await suggestedTo(actor)).toEqual([
      expect.objectContaining({ kind: "moment_question", note: "main", places: [portal] }),
      expect.objectContaining({ kind: "moment_question", note: null, places: [notes], moments: [expect.objectContaining({ place: "notes", title: null })] }),
    ]);
  });

  it("group with moments at GitHub at the same repository only, and leave the note to issues and pull requests", async () => {
    const { actor, token } = await withMachine();
    activity.connect(actor.userId, [
      activityMoment({ at: inAmsterdam("09:50"), kind: "pull_request_opened", title: "Repair the login" }),
      activityMoment({ at: inAmsterdam("10:20"), kind: "commit", title: "Test the login" }),
      activityMoment({ at: inAmsterdam("10:05"), kind: "commit", madeWithAgent: true }),
      activityMoment({ at: inAmsterdam("13:20"), kind: "commit", title: "Tidy up" }),
    ]);
    await prompts(token, ["09:32", "10:30", "13:00"]);
    await prompts(token, ["11:00", "11:10"], { place: shop });

    expect(await shownTo(actor)).toEqual([
      "09:15 to 10:30: 09:32 prompt, 09:50 pull_request_opened, 10:05 commit, 10:20 commit, 10:30 prompt",
      "10:45 to 11:10: 11:00 prompt, 11:10 prompt",
      "12:45 to 13:20: 13:00 prompt, 13:20 commit",
    ]);
    expect((await suggestedTo(actor)).map((suggestion) => suggestion.kind === "block" && suggestion.note)).toEqual(["Repair the login", "main", null]);
  });

  it("are at the same repository as moments at GitHub when the remote spells it with other capitals, also for what was chosen", async () => {
    const { actor, token } = await withMachine();
    const project = await projectOf(actor);
    const asGitHubSpellsIt = repository("Acme/Portal");
    activity.connect(actor.userId, [
      activityMoment({ at: inAmsterdam("09:50"), places: [asGitHubSpellsIt] }),
      activityMoment({ at: inAmsterdam("14:00"), places: [asGitHubSpellsIt] }),
    ]);
    await prompts(token, ["09:32", "16:00"]);
    expect(await shownTo(actor)).toEqual(["09:15 to 09:50: 09:32 prompt, 09:50 commit", "how long: 14:00 commit", "how long: 16:00 prompt"]);
    const [morning] = await suggestedTo(actor);

    await approveActivitySuggestion(database, actor, sources, { ...day, id: morning!.id, projectId: project.id });

    const [, atGitHub] = (await suggestedTo(actor)).filter(({ kind }) => kind === "moment_question").reverse();
    expect(atGitHub).toMatchObject({ projectId: project.id, places: [asGitHubSpellsIt] });

    await neverSuggestActivityFrom(database, actor, sources, { ...day, id: atGitHub!.id, place: asGitHubSpellsIt });

    expect(await shownTo(actor)).toEqual([]);
    expect(await listNeverSuggestedPlaces(database, actor)).toEqual([asGitHubSpellsIt]);

    await suggestPlaceAgain(database, actor, portal);

    expect(await shownTo(actor)).toEqual(["how long: 14:00 commit", "how long: 16:00 prompt"]);
  });

  it.each([
    ["acme/portal", "Acme/Portal"],
    ["Acme/Portal", "acme/portal"],
  ])("follow the latest choice when a repository was chosen earlier as both %s and %s", async (latest, earlier) => {
    const { actor, token } = await withMachine();
    const project = await projectOf(actor);
    const chosen = { workspaceId: actor.workspaceId, userId: actor.userId, placeKind: "repository" as const };
    await asUser(database, actor, (transaction) =>
      transaction.insert(activityChoices).values([
        { ...chosen, placeId: latest, placeName: latest, projectId: project.id, chosenAt: new Date("2026-12-17T10:00:00Z") },
        { ...chosen, placeId: earlier, placeName: earlier, projectId: null, chosenAt: new Date("2026-12-16T10:00:00Z") },
      ]),
    );
    await report(token, "09:32");

    expect(await suggestedTo(actor)).toEqual([expect.objectContaining({ projectId: project.id })]);
  });

  it("name at most two branches in the note", async () => {
    const { actor, token } = await withMachine();
    for (const [time, branch] of [["09:00", "one"], ["09:10", "one"], ["09:20", "two"], ["09:30", "three"]] as const) await report(token, time, { branch });

    expect(await suggestedTo(actor)).toEqual([expect.objectContaining({ note: "one, two" })]);
  });

  it("make no suggestion in busy time", async () => {
    const { actor, token } = await withMachine();
    calendar.connect(actor.userId, [calendarEvent({ title: "Weekly", startsAt: inAmsterdam("11:00"), endsAt: inAmsterdam("12:00") })]);
    await prompts(token, ["11:10", "11:20", "11:40"]);

    expect(await shownTo(actor)).toEqual([]);
  });

  it("are handled once their suggestion is approved, and the choice for the repository also counts for GitHub, gaps and approving all", async () => {
    const { actor, token } = await withMachine();
    const project = await projectOf(actor);
    await prompts(token, ["09:15", "09:30"]);
    const [morning] = await suggestedTo(actor);

    const hour = await approveActivitySuggestion(database, actor, sources, { ...day, id: morning!.id, projectId: project.id });

    expect(hour).toMatchObject({ note: "main", source: "activity", durationMinutes: 30 });
    expect(await shownTo(actor)).toEqual([]);
    activity.connect(actor.userId, [activityMoment({ at: inAmsterdam("11:15") })]);
    await report(token, "11:30");
    expect(await shownTo(actor)).toEqual(["gap 09:30 to 11:00", "11:00 to 11:30: 11:15 commit, 11:30 prompt"]);
    expect(await approveAllSuggestions(database, actor, sources, day)).toEqual([expect.objectContaining({ project: expect.objectContaining({ id: project.id }) })]);
  });

  it("do not come back once ignored, also when the machine reports them again", async () => {
    const { actor, token } = await withMachine();
    await report(token, "09:32");
    const [question] = await suggestedTo(actor);

    await ignoreActivitySuggestion(database, actor, sources, { ...day, id: question!.id });
    await report(token, "09:32");

    expect(await shownTo(actor)).toEqual([]);
  });

  it("are never suggested from a repository or folder the user does not want suggested", async () => {
    const { actor, token } = await withMachine();
    await report(token, "09:32");
    await report(token, "14:00", { place: notes, branch: null });
    const [atPortal, inNotes] = await suggestedTo(actor);

    await neverSuggestActivityFrom(database, actor, sources, { ...day, id: atPortal!.id, place: portal });
    await neverSuggestActivityFrom(database, actor, sources, { ...day, id: inNotes!.id, place: notes });

    expect(await shownTo(actor)).toEqual([]);
    expect(await listNeverSuggestedPlaces(database, actor)).toEqual([portal, notes]);
  });

  it("stay after the machine is revoked, and are the user's own only", async () => {
    const [{ actor, token, machine }, other] = [await withMachine(), await withMachine()];
    await report(token, "09:32");
    await revokeMachine(database, actor, machine.id);

    expect(await shownTo(actor)).toEqual(["how long: 09:32 prompt"]);
    expect(await shownTo(other.actor)).toEqual([]);
  });
});

describe("prompts on a machine where the user does not type them", () => {
  it("are no moments, until the answer on the machine changes for everything it reported", async () => {
    const { actor, token, machine } = await withMachine({ typesPrompts: false });
    activity.connect(actor.userId, [activityMoment({ at: inAmsterdam("09:50") })]);
    await prompts(token, ["09:32", "09:58"]);
    expect(await shownTo(actor)).toEqual(["how long: 09:50 commit"]);

    await changeMachine(database, actor, machine.id, { name: "Laptop", typesPrompts: true });
    expect(await shownTo(actor)).toEqual(["09:15 to 10:00: 09:32 prompt, 09:50 commit, 09:58 prompt"]);

    await changeMachine(database, actor, machine.id, { name: "Laptop", typesPrompts: false });
    expect(await shownTo(actor)).toEqual(["how long: 09:50 commit"]);
  });

  it("leave out only that machine's when another is typed on", async () => {
    const { actor, token } = await withMachine({ typesPrompts: false });
    const laptop = await addMachine(database, actor, { name: "Laptop", typesPrompts: true });
    await report(token, "09:32");
    await report(laptop.token, "09:58");

    expect(await shownTo(actor)).toEqual(["how long: 09:58 prompt"]);
  });
});

describe("the sources next to prompts", () => {
  it("can be missing altogether, and nothing is connected without a machine the user types on either", async () => {
    const [typed, untyped] = [await withMachine(), await withMachine({ typesPrompts: false })];
    await report(typed.token, "09:32");
    await report(untyped.token, "09:32");

    for (const from of [sources, { activity: null, calendar: null }]) {
      expect(await shownTo(typed.actor, from)).toEqual(["how long: 09:32 prompt"]);
      await expect(suggestedTo(untyped.actor, from)).rejects.toThrow(NoActivitySourceConnected);
    }
  });

  it("are not needed to approve, ignore or approve all", async () => {
    const { actor, token } = await withMachine();
    const project = await projectOf(actor);
    const none: ActivitySources = { activity: null, calendar: null };
    await prompts(token, ["09:15", "09:30"]);
    await report(token, "11:00", { place: notes, branch: null });
    await prompts(token, ["14:15", "14:30"]);
    const [morning, inNotes] = await suggestedTo(actor, none);

    expect(await approveActivitySuggestion(database, actor, none, { ...day, id: morning!.id, projectId: project.id })).toMatchObject({
      startsAt: "2026-12-18T08:00:00.000Z",
      durationMinutes: 30,
    });
    await ignoreActivitySuggestion(database, actor, none, { ...day, id: inNotes!.id });

    expect(await approveAllSuggestions(database, actor, none, day)).toEqual([
      expect.objectContaining({ startsAt: "2026-12-18T13:00:00.000Z", durationMinutes: 30, project: expect.objectContaining({ id: project.id }) }),
    ]);
    expect((await shownTo(actor, none)).filter((shown) => !shown.startsWith("gap"))).toEqual([]);
  });

  it("do not hide them when one cannot be reached, which is named", async () => {
    const { actor, token } = await withMachine();
    await report(token, "09:32");
    const unreachable = combinedActivity([{ provider: "github", momentsOf: () => Promise.reject(new ActivityUnavailable()) }]);

    expect(await shownTo(actor, { activity: unreachable, calendar })).toEqual(["how long: 09:32 prompt"]);
    expect((await listActivitySuggestions(database, actor, { activity: unreachable, calendar }, day)).unavailableSources).toEqual(["github"]);
  });
});
