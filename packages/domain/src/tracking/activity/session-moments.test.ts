import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../../test/identity";
import { createIdentity, type Actor } from "../../identity/identity";
import { addClient } from "../add-client";
import { addProject } from "../add-project";
import { machineOfToken, reportAgentEvent, type AgentEvent, type AgentPlace } from "../agent/agent-events";
import { listAgentSessions } from "../agent/agent-sessions";
import { addMachine, revokeMachine } from "../agent/machines";
import type { ActivityMoment, MomentKind } from "./activity-source";
import { approveActivitySuggestion, listActivitySuggestions, neverSuggestActivityFrom } from "./activity-suggestions";
import { activityMoment, fakeActivitySource, repository } from "./fake-activity-source";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const day = { date: "2026-12-18", timeZone: "Europe/Amsterdam" };
const activity = fakeActivitySource();
const sources = { activity, calendar: null };
const portal: AgentPlace = { kind: "repository", id: "acme/portal", name: "acme/portal" };
const shop: AgentPlace = { kind: "repository", id: "northwind/shop", name: "northwind/shop" };

function inAmsterdam(time: string, date = day.date) {
  return `${date}T${time.length === 5 ? `${time}:00` : time}+01:00`;
}

async function signUp() {
  return (await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })).actor;
}

async function machineOf(actor: Actor, { name = "Server", typesPrompts = false } = {}) {
  const { machine, token } = await addMachine(database, actor, { name, typesPrompts });
  async function report(kind: AgentEvent["kind"], at: Date, event: Partial<AgentEvent>) {
    await reportAgentEvent(database, await machineOfToken(database, token), { agent: "Claude Code", sessionId: name, kind, at, place: portal, branch: "main", ...event }, at);
  }
  return {
    machine,
    async works(from: string, to: string, event: Partial<AgentEvent> = {}, [startDate, endDate] = [day.date, day.date]) {
      await report("prompt", new Date(inAmsterdam(from, startDate)), event);
      await report("stop", new Date(inAmsterdam(to, endDate)), event);
    },
  };
}

async function userWithMachine(answers?: { typesPrompts: boolean }) {
  const actor = await signUp();
  return { actor, ...(await machineOf(actor, answers)) };
}

async function projectOf(actor: Actor) {
  const client = await addClient(database, actor, { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" });
  return addProject(database, actor, { clientId: client.id, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" }, startsOn: "2026-12-01" });
}

function commitAt(time: string, moment: Partial<ActivityMoment> = {}) {
  return activityMoment({ ...moment, at: inAmsterdam(time) });
}

async function shownTo(actor: Actor) {
  return (await listActivitySuggestions(database, actor, sources, day)).suggestions.map((suggestion) => {
    if (suggestion.kind === "gap_question") return `gap ${suggestion.start} to ${suggestion.end}`;
    const moments = suggestion.moments.map(({ time, kind }) => `${time} ${kind}`).join(", ");
    return suggestion.kind === "block" ? `${suggestion.start} to ${suggestion.end}: ${moments}` : `how long: ${moments}`;
  });
}

async function sessionNamesOf(actor: Actor) {
  const days = await listAgentSessions(database, actor, day);
  return new Map(days.flatMap(({ sessions }) => sessions.map(({ id, machine }) => [id, machine.name] as const)));
}

async function underSessionsOf(actor: Actor) {
  const { sessionMoments } = await listActivitySuggestions(database, actor, sources, day);
  const names = await sessionNamesOf(actor);
  return sessionMoments.map(({ sessionId, date, moments }) => `${names.get(sessionId)} on ${date}: ${moments.map(({ time, kind }) => `${time} ${kind}`).join(", ")}`);
}

describe("a GitHub moment inside a work stretch at the same repository", () => {
  it("is listed under the session with its time, kind, title and link, and makes no block and no moment question", async () => {
    const { actor, works } = await userWithMachine();
    await works("09:00", "10:00");
    await works("14:00", "14:30");
    activity.connect(actor.userId, [
      commitAt("09:50", { kind: "comment", title: "Login fails", url: "https://github.com/acme/portal/issues/7" }),
      commitAt("09:20"),
      commitAt("14:10"),
    ]);

    const { suggestions, sessionMoments } = await listActivitySuggestions(database, actor, sources, day);

    const [sessionId] = [...(await sessionNamesOf(actor)).keys()];
    expect(suggestions).toEqual([]);
    expect(sessionMoments).toEqual([
      {
        sessionId,
        date: "2026-12-18",
        moments: [
          expect.objectContaining({ time: "09:20", kind: "commit" }),
          {
            at: "2026-12-18T08:50:00.000Z",
            time: "09:50",
            kind: "comment",
            source: "github",
            agent: null,
            place: "acme/portal",
            title: "Login fails",
            url: "https://github.com/acme/portal/issues/7",
            madeWithAgent: false,
          },
          expect.objectContaining({ time: "14:10", kind: "commit" }),
        ],
      },
    ]);
  });

  const kinds: MomentKind[] = ["commit", "pull_request_opened", "pull_request_merged", "pull_request_closed", "review", "comment", "issue_opened", "issue_closed"];

  it.each(kinds)("belongs to the session when it is a %s", async (kind) => {
    const { actor, works } = await userWithMachine();
    await works("09:00", "10:00");
    activity.connect(actor.userId, [commitAt("09:20", { kind })]);

    expect(await shownTo(actor)).toEqual([]);
    expect(await underSessionsOf(actor)).toEqual([`Server on 2026-12-18: 09:20 ${kind}`]);
  });

  it("has one minute of room on both sides", async () => {
    const { actor, works } = await userWithMachine();
    await works("09:00", "10:00");
    activity.connect(actor.userId, [commitAt("08:58:59"), commitAt("08:59"), commitAt("10:01"), commitAt("10:01:01")]);

    expect(await underSessionsOf(actor)).toEqual(["Server on 2026-12-18: 08:59 commit, 10:01 commit"]);
    expect(await shownTo(actor)).toEqual(["how long: 08:58 commit", "how long: 10:01 commit"]);
  });

  it("belongs to the session whatever the capitals of the repository", async () => {
    const { actor, works } = await userWithMachine();
    await works("09:00", "10:00");
    activity.connect(actor.userId, [commitAt("09:20", { places: [repository("Acme/Portal")] })]);

    expect(await shownTo(actor)).toEqual([]);
    expect(await underSessionsOf(actor)).toEqual(["Server on 2026-12-18: 09:20 commit"]);
  });

  it("belongs to sessions on every machine, a revoked one included, and to each of those side by side", async () => {
    const actor = await signUp();
    const [server, laptop] = [await machineOf(actor), await machineOf(actor, { name: "Laptop", typesPrompts: true })];
    await server.works("09:00", "10:00");
    await laptop.works("09:30", "11:00");
    await revokeMachine(database, actor, server.machine.id);
    activity.connect(actor.userId, [commitAt("09:10"), commitAt("09:40"), commitAt("10:40")]);

    expect(await underSessionsOf(actor)).toEqual(["Server on 2026-12-18: 09:10 commit, 09:40 commit", "Laptop on 2026-12-18: 09:40 commit, 10:40 commit"]);
    expect(await shownTo(actor)).toEqual(["how long: 09:30 prompt"]);
  });

  it("goes with the day its stretch started, also past midnight and when the agent worked on for days", async () => {
    const { actor, works } = await userWithMachine();
    await works("23:30", "00:30", {}, ["2026-12-16", "2026-12-17"]);
    await works("08:00", "12:00", { sessionId: "long" }, ["2026-12-09", "2026-12-14"]);
    activity.connect(actor.userId, [commitAt("09:00"), activityMoment({ at: inAmsterdam("00:10", "2026-12-17") }), activityMoment({ at: inAmsterdam("15:00", "2026-12-13") })]);

    expect(await underSessionsOf(actor)).toEqual(["Server on 2026-12-16: 00:10 commit"]);
    expect(await shownTo(actor)).toEqual(["how long: 09:00 commit"]);
  });

  it("goes with the stretch that contains it before one that ended or started less than a minute away", async () => {
    const { actor, works } = await userWithMachine();
    await works("23:30:00", "23:59:50", {}, ["2026-12-16", "2026-12-16"]);
    await works("00:00:05", "00:30:00", {}, ["2026-12-17", "2026-12-17"]);
    activity.connect(actor.userId, [activityMoment({ at: inAmsterdam("23:59:45", "2026-12-16") }), activityMoment({ at: inAmsterdam("00:00:30", "2026-12-17") })]);

    expect(await underSessionsOf(actor)).toEqual(["Server on 2026-12-16: 23:59 commit", "Server on 2026-12-17: 00:00 commit"]);
  });

  it("is no edge of a gap question", async () => {
    const { actor, works } = await userWithMachine();
    const project = await projectOf(actor);
    activity.connect(actor.userId, [commitAt("09:15"), commitAt("09:30"), commitAt("11:00")]);
    const { suggestions: [morning] } = await listActivitySuggestions(database, actor, sources, day);
    await approveActivitySuggestion(database, actor, sources, { ...day, id: morning!.id, projectId: project.id });
    expect(await shownTo(actor)).toEqual(["gap 09:30 to 11:00", "how long: 11:00 commit"]);

    await works("10:50", "11:10");

    expect(await shownTo(actor)).toEqual([]);
  });

  it("is not listed when its repository is never suggested in this workspace", async () => {
    const { actor, works } = await userWithMachine();
    await works("09:00", "10:00");
    activity.connect(actor.userId, [commitAt("09:20"), commitAt("12:00")]);
    const { suggestions: [question] } = await listActivitySuggestions(database, actor, sources, day);

    await neverSuggestActivityFrom(database, actor, sources, { ...day, id: question!.id, place: portal });

    expect(await shownTo(actor)).toEqual([]);
    expect(await underSessionsOf(actor)).toEqual([]);
  });

  it("belongs to the sessions of the user only", async () => {
    const [{ works }, other] = [await userWithMachine(), await signUp()];
    await works("09:00", "10:00");
    activity.connect(other.userId, [commitAt("09:20")]);

    expect(await shownTo(other)).toEqual(["how long: 09:20 commit"]);
    expect(await underSessionsOf(other)).toEqual([]);
  });
});

describe("a moment that belongs to no session", () => {
  it("is one between two stretches or at another repository, which stays the user's own", async () => {
    const { actor, works } = await userWithMachine();
    await works("09:00", "09:10");
    await works("11:00", "11:10");
    await works("14:00", "15:00", { place: shop });
    activity.connect(actor.userId, [commitAt("10:00"), commitAt("14:20"), commitAt("14:40")]);

    expect(await shownTo(actor)).toEqual(["how long: 10:00 commit", "14:05 to 14:40: 14:20 commit, 14:40 commit"]);
    expect(await underSessionsOf(actor)).toEqual([]);
  });

  it("is one at Linear or a prompt, also during a stretch", async () => {
    const { actor, works } = await userWithMachine({ typesPrompts: true });
    await works("09:00", "10:00");
    activity.connect(actor.userId, [commitAt("09:20", { source: "linear", kind: "comment", places: [{ kind: "linear_team", id: "acme", name: "Acme" }] })]);

    expect(await shownTo(actor)).toEqual(["how long: 09:00 prompt", "how long: 09:20 comment"]);
    expect(await underSessionsOf(actor)).toEqual([]);
  });

  it("is none without GitHub connected, while the sessions show", async () => {
    const { actor, works } = await userWithMachine({ typesPrompts: true });
    await works("09:00", "10:00");

    expect(await shownTo(actor)).toEqual(["how long: 09:00 prompt"]);
    expect(await underSessionsOf(actor)).toEqual([]);
    expect([...(await sessionNamesOf(actor)).values()]).toEqual(["Server"]);
  });
});

describe("a commit made with an agent", () => {
  it("moves from the block to the session that covers it, and stays under the block when none does", async () => {
    const { actor, works } = await userWithMachine();
    activity.connect(actor.userId, [commitAt("09:30"), commitAt("09:40", { madeWithAgent: true }), commitAt("09:50", { madeWithAgent: true }), commitAt("10:00")]);
    expect(await shownTo(actor)).toEqual(["09:15 to 10:00: 09:30 commit, 09:40 commit, 09:50 commit, 10:00 commit"]);

    await works("09:45", "09:55");

    expect(await shownTo(actor)).toEqual(["09:15 to 10:00: 09:30 commit, 09:40 commit, 10:00 commit"]);
    expect(await underSessionsOf(actor)).toEqual(["Server on 2026-12-18: 09:50 commit"]);
  });
});
