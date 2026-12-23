import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { sessionHeaders, testIdentityOptions } from "../../../test/identity";
import { invalidFieldsOf } from "../../../test/invalid-input";
import { colleagueOf } from "../../../test/members";
import { createIdentity, Forbidden, type Actor } from "../../identity/identity";
import { changeProfile } from "../../identity/profile";
import { removeMember } from "../../identity/team-changes";
import { addClient } from "../add-client";
import { addProject } from "../add-project";
import { getWeek } from "../get-week";
import { listUnbilledTime, summariseTime } from "../time-overview";
import { machineOfToken, reportAgentEvent, type AgentPlace } from "./agent-events";
import { listAgentSessions } from "./agent-sessions";
import { listAgentTime, type AgentTimeFilter } from "./agent-time";
import { addMachine } from "./machines";
import { chooseProjectFromAgentSession, neverSuggestPlaceOfAgentSession } from "./session-project";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const portal: AgentPlace = { kind: "repository", id: "acme/portal", name: "acme/portal" };
const app: AgentPlace = { kind: "repository", id: "acme/app", name: "acme/app" };
const notes: AgentPlace = { kind: "folder", id: "notes", name: "notes" };
const timeZone = "Europe/Amsterdam";
const week = { from: "2026-12-21", to: "2026-12-27", timeZone };

async function signedUp() {
  return identity.signUp({ name: "Olivia Owner", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
}

async function colleague(owner: Actor, name: string, role: "admin" | "member") {
  const actor = await colleagueOf(database, identity, owner, role);
  await changeProfile(database, actor, { name });
  return actor;
}

async function projectOf(admin: Actor, name: string) {
  const client = await addClient(database, admin, { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" });
  const project = await addProject(database, admin, { clientId: client.id, name, hourlyRate: { amount: 10000, currency: "EUR" } });
  return { id: project.id, name, client: { id: client.id, name: "Acme" } };
}

async function machineOf(actor: Actor) {
  const { token } = await addMachine(database, actor, { name: "Laptop", typesPrompts: false });
  async function report(kind: "prompt" | "stop", localTime: string, place: AgentPlace, sessionId: string) {
    const at = new Date(`${localTime}+01:00`);
    await reportAgentEvent(database, await machineOfToken(database, token), { agent: "Claude Code", sessionId, kind, at, place, branch: "main" }, at);
  }
  return async (place: AgentPlace, from: string, to: string, sessionId: string = randomUUID()) => {
    await report("prompt", from, place, sessionId);
    await report("stop", to, place, sessionId);
  };
}

async function sessionAt(actor: Actor, place: AgentPlace) {
  const days = await listAgentSessions(database, actor, { date: "2026-12-27", timeZone });
  const session = days.flatMap(({ sessions }) => sessions).find(({ places }) => places.some(({ id }) => id === place.id));
  return session!.id;
}

async function choose(actor: Actor, place: AgentPlace, projectId: string) {
  await chooseProjectFromAgentSession(database, actor, { id: await sessionAt(actor, place), place, projectId });
}

function agentTimeOf(actor: Actor, filter: Partial<AgentTimeFilter> = {}) {
  return listAgentTime(database, actor, { ...week, ...filter });
}

async function team() {
  const { actor: owner, sessionCookies } = await signedUp();
  const admin = await colleague(owner, "Adam Admin", "admin");
  const member = await colleague(owner, "Mia Member", "member");
  const website = await projectOf(owner, "Website");
  for (const [actor, minutes] of [[owner, 10], [admin, 20], [member, 30]] as const) {
    const work = await machineOf(actor);
    await work(portal, "2026-12-22T09:00:00", `2026-12-22T09:${minutes}:00`);
    await work(notes, "2026-12-22T10:00:00", "2026-12-22T10:05:00");
    await choose(actor, portal, website.id);
  }
  const personOf = (actor: Actor, name: string) => ({ id: actor.userId, name });
  const people = { owner: personOf(owner, "Olivia Owner"), admin: personOf(admin, "Adam Admin"), member: personOf(member, "Mia Member") };
  return { owner, sessionCookies, admin, member, website, people };
}

describe("the agent time of a period", () => {
  it("is added up per project, sessions side by side each in full, with one line for the places without a project", async () => {
    const { actor } = await signedUp();
    const website = await projectOf(actor, "Website");
    const shop = await projectOf(actor, "Shop");
    const work = await machineOf(actor);
    await work(portal, "2026-12-21T09:00:00", "2026-12-21T09:30:00", "one");
    await work(app, "2026-12-21T09:40:00", "2026-12-21T09:50:00", "one");
    await work(portal, "2026-12-21T09:10:00", "2026-12-21T09:30:00", "two");
    await work(portal, "2026-12-23T09:00:00", "2026-12-23T10:00:00", "one");
    await work({ ...app, id: "acme/shop", name: "acme/shop" }, "2026-12-23T11:00:00", "2026-12-23T11:15:00");
    await work({ ...app, id: "acme/other", name: "acme/other" }, "2026-12-23T12:00:00", "2026-12-23T12:07:00");
    await work(notes, "2026-12-24T09:00:00", "2026-12-24T09:05:00");
    await choose(actor, portal, website.id);
    await choose(actor, app, website.id);
    await choose(actor, { ...app, id: "acme/shop" }, shop.id);

    const person = { id: actor.userId, name: "Olivia Owner" };
    expect(await agentTimeOf(actor)).toEqual([
      { person, project: shop, minutes: 15 },
      { person, project: website, minutes: 120 },
      { person, project: null, minutes: 12 },
    ]);
  });

  it("holds the work stretches that start in it, in the time zone asked", async () => {
    const { actor } = await signedUp();
    const work = await machineOf(actor);
    await work(notes, "2026-12-20T23:50:00", "2026-12-21T00:20:00");
    await work(notes, "2026-12-21T00:30:00", "2026-12-21T00:31:00");
    await work(notes, "2026-12-27T23:58:00", "2026-12-28T00:02:00");
    await work(notes, "2026-12-28T00:10:00", "2026-12-28T00:20:00");
    const minutesIn = async (zone: string) => (await agentTimeOf(actor, { timeZone: zone })).map(({ minutes }) => minutes);

    expect(await minutesIn(timeZone)).toEqual([5]);
    expect(await minutesIn("UTC")).toEqual([14]);
  });

  it("leaves out the places that are never suggested in this workspace", async () => {
    const { actor } = await signedUp();
    const work = await machineOf(actor);
    await work(notes, "2026-12-22T09:00:00", "2026-12-22T09:05:00");
    await neverSuggestPlaceOfAgentSession(database, actor, { id: await sessionAt(actor, notes), place: notes });

    expect(await agentTimeOf(actor)).toEqual([]);
  });

  it("follows the client and the project asked, and then leaves out the time without a project", async () => {
    const { owner, website, people } = await team();
    const shop = await projectOf(owner, "Shop");
    const ofOwner = (filter: Partial<AgentTimeFilter>) => agentTimeOf(owner, { personId: owner.userId, ...filter });
    const onWebsite = [{ person: people.owner, project: website, minutes: 10 }];

    expect(await ofOwner({ projectId: website.id })).toEqual(onWebsite);
    expect(await ofOwner({ clientId: website.client.id })).toEqual(onWebsite);
    expect(await ofOwner({ clientId: shop.client.id })).toEqual([]);
    expect(await ofOwner({ clientId: shop.client.id, projectId: website.id })).toEqual([]);
    expect(Object.keys(await invalidFieldsOf(ofOwner({ clientId: "Acme", projectId: "Website" })))).toEqual(["clientId", "projectId"]);
  });

  it("can be any period from the first day there is to the last, in any time zone", async () => {
    const { actor } = await signedUp();
    const work = await machineOf(actor);
    await work(notes, "2026-12-22T09:00:00", "2026-12-22T09:05:00");

    for (const zone of ["UTC", "Pacific/Kiritimati", "Etc/GMT+12"]) {
      expect(await agentTimeOf(actor, { from: "0001-01-01", to: "9999-12-31", timeZone: zone })).toMatchObject([{ minutes: 5 }]);
      expect(await agentTimeOf(actor, { from: "0001-01-01", to: "0001-01-01", timeZone: zone })).toEqual([]);
      expect(await agentTimeOf(actor, { from: "9999-12-31", to: "9999-12-31", timeZone: zone })).toEqual([]);
    }
  });

  it("needs a first and a last day in order and a time zone", async () => {
    const { actor } = await signedUp();

    expect(Object.keys(await invalidFieldsOf(agentTimeOf(actor, { from: "monday", to: "", timeZone: "Mars" })))).toEqual(["from", "to", "timeZone"]);
    expect(Object.keys(await invalidFieldsOf(agentTimeOf(actor, { from: "2026-12-27", to: "2026-12-21" })))).toEqual(["to"]);
  });

  it("is never an hour, unbilled time or part of a total of hours", async () => {
    const { owner } = await team();

    expect(await getWeek(database, owner, "2026-12-22")).toMatchObject({ totalMinutes: 0, rows: [] });
    expect(await summariseTime(database, owner, week)).toMatchObject({ minutes: 0, clients: [] });
    expect(await listUnbilledTime(database, owner)).toMatchObject({ minutes: 0, entries: [] });
  });
});

describe("who sees agent time", () => {
  let shared: Awaited<ReturnType<typeof team>>;
  beforeAll(async () => {
    shared = await team();
  });

  it("an owner and an admin: that of everyone on the projects, and only their own without a project", async () => {
    const { owner, admin, website, people } = shared;
    const onWebsite = [
      { person: people.admin, project: website, minutes: 20 },
      { person: people.member, project: website, minutes: 30 },
      { person: people.owner, project: website, minutes: 10 },
    ];

    expect(await agentTimeOf(owner)).toEqual([...onWebsite, { person: people.owner, project: null, minutes: 5 }]);
    expect(await agentTimeOf(admin)).toEqual([...onWebsite, { person: people.admin, project: null, minutes: 5 }]);
  });

  it("an owner and an admin who ask for one person: only the projects of that person, and also the rest of their own", async () => {
    const { owner, admin, member, website, people } = shared;
    const ofMember = [{ person: people.member, project: website, minutes: 30 }];

    expect(await agentTimeOf(owner, { personId: member.userId })).toEqual(ofMember);
    expect(await agentTimeOf(admin, { personId: member.userId })).toEqual(ofMember);
    expect(await agentTimeOf(admin, { personId: owner.userId })).toEqual([{ person: people.owner, project: website, minutes: 10 }]);
    expect(await agentTimeOf(owner, { personId: owner.userId })).toEqual([
      { person: people.owner, project: website, minutes: 10 },
      { person: people.owner, project: null, minutes: 5 },
    ]);
  });

  it("an owner and an admin: whole days in UTC of others, whatever time zone they ask, so that moving it does not tell when someone worked", async () => {
    const { owner, admin, member, people } = shared;
    const day = { from: "2026-12-22", to: "2026-12-22" };
    const minutesOfMember = async (actor: Actor, timeZone: string, filter: Partial<AgentTimeFilter> = {}) =>
      (await agentTimeOf(actor, { ...day, timeZone, ...filter })).filter(({ person }) => person.id === people.member.id).map(({ minutes }) => minutes);

    for (const zone of ["UTC", "Pacific/Kiritimati", "+08:05"]) {
      expect(await minutesOfMember(owner, zone)).toEqual([30]);
      expect(await minutesOfMember(admin, zone, { personId: member.userId })).toEqual([30]);
    }
    expect(await minutesOfMember(member, "Pacific/Kiritimati")).toEqual([30, 5]);
    expect(await minutesOfMember(member, "Pacific/Kiritimati", { from: "2026-12-23", to: "2026-12-23" })).toEqual([]);
    expect((await agentTimeOf(owner, { from: "2026-12-23", to: "2026-12-23", timeZone: "Pacific/Kiritimati" }))).toEqual([]);
  });

  it("a member: only their own", async () => {
    const { owner, member, website, people } = shared;
    const own = [
      { person: people.member, project: website, minutes: 30 },
      { person: people.member, project: null, minutes: 5 },
    ];

    expect(await agentTimeOf(member)).toEqual(own);
    expect(await agentTimeOf(member, { personId: member.userId })).toEqual(own);
    await expect(agentTimeOf(member, { personId: owner.userId })).rejects.toThrow(Forbidden);
  });

  it("the same user in another workspace: all of it without a project, until they choose one there", async () => {
    const { owner, sessionCookies, website, people } = shared;
    const elsewhere = await identity.createWorkspace(sessionHeaders(sessionCookies), { name: "Side business" });

    expect(await agentTimeOf(elsewhere)).toEqual([{ person: people.owner, project: null, minutes: 15 }]);

    const side = await projectOf(elsewhere, "Side project");
    await choose(elsewhere, notes, side.id);

    expect(await agentTimeOf(elsewhere)).toEqual([
      { person: people.owner, project: side, minutes: 5 },
      { person: people.owner, project: null, minutes: 10 },
    ]);
    expect(await agentTimeOf(owner, { personId: owner.userId })).toEqual([
      { person: people.owner, project: website, minutes: 10 },
      { person: people.owner, project: null, minutes: 5 },
    ]);
  });

  it("nobody that of someone in another workspace", async () => {
    const { actor: stranger } = await signedUp();

    expect(await agentTimeOf(stranger, { personId: shared.member.userId })).toEqual([]);
  });

  it("nobody that of someone who was removed", async () => {
    const { actor: owner } = await signedUp();
    const member = await colleague(owner, "Mia Member", "member");
    const website = await projectOf(owner, "Website");
    const work = await machineOf(member);
    await work(portal, "2026-12-22T09:00:00", "2026-12-22T09:30:00");
    await choose(member, portal, website.id);
    expect(await agentTimeOf(owner)).toHaveLength(1);

    await removeMember(database, owner, member.userId);

    expect(await agentTimeOf(owner)).toEqual([]);
    expect(await agentTimeOf(owner, { personId: member.userId })).toEqual([]);
  });
});
