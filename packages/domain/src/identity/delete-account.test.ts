import { randomUUID } from "node:crypto";
import {
  accounts,
  activityChoices,
  agentEvents,
  agentSessionBookings,
  asMemberUser,
  calendarChoices,
  calendarLinks,
  closeDatabase,
  confirmations,
  createDatabase,
  enterMemberUser,
  eq,
  ignoredGaps,
  invitations,
  inWorkspace,
  machines,
  oauthClients,
  oauthConsents,
  oauthRefreshTokens,
  sessions,
  users,
  verifications,
  workspaces,
} from "@huygen/db";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { hourWithTimes } from "../../test/hours";
import { sessionHeaders, testIdentityOptions } from "../../test/identity";
import { invalidFieldsOf } from "../../test/invalid-input";
import { issueConfirmation } from "../confirmation/confirmation";
import { addClient } from "../tracking/add-client";
import { addProject } from "../tracking/add-project";
import { approveActivitySuggestion, ignoreActivitySuggestion, listActivitySuggestions } from "../tracking/activity/activity-suggestions";
import { activityMoment, fakeActivitySource } from "../tracking/activity/fake-activity-source";
import { projectWithTask } from "../../test/agent-sessions";
import { addTimeEntry } from "../tracking/add-time-entry";
import { machineOfToken, reportAgentEvent, UnknownMachineToken } from "../tracking/agent/agent-events";
import { listAgentSessions } from "../tracking/agent/agent-sessions";
import { bookAgentSession } from "../tracking/agent/book-agent-session";
import { addMachine } from "../tracking/agent/machines";
import { addCalendarLink } from "../tracking/calendar/calendar-links";
import { approveCalendarSuggestion } from "../tracking/calendar/calendar-suggestions";
import { calendarEvent, fakeCalendar } from "../tracking/calendar/fake-calendar";
import { listUnbilledTime } from "../tracking/time-overview";
import { connectApp } from "./connected-apps";
import { createIdentity, Forbidden, InvalidCredentials, Unauthenticated, type Actor } from "./identity";
import { fakeEmailTransport } from "../billing/fake-email-transport";
import { inviteColleague, listTeam } from "./invitations";
import { leaveWorkspace, transferOwnership } from "./team-changes";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const password = "correct horse battery";

const globex = { name: "Globex", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

interface Account {
  actor: Actor;
  email: string;
  headers: Headers;
}

async function signedUp(name: string): Promise<Account> {
  const email = `${randomUUID()}@example.com`;
  const { actor, sessionCookies } = await identity.signUp({ name, email, password });
  await inWorkspace(database, actor.workspaceId, (transaction) =>
    transaction.update(workspaces).set({ companyName: `${name} Studio` }).where(eq(workspaces.id, actor.workspaceId)),
  );
  return { actor, email, headers: sessionHeaders(sessionCookies) };
}

async function joined(account: Account, owner: Actor): Promise<Actor> {
  const transport = fakeEmailTransport();
  await inviteColleague(database, owner, { email: account.email, role: "admin" }, { transport, appUrl: "https://huygen.example" });
  const token = transport.sentEmails()[0]!.text.match(/invitations\/([\w-]+)/)![1]!;
  return identity.acceptInvitation(account.headers, token);
}

async function workspaceExists(workspaceId: string) {
  const [workspace] = await inWorkspace(database, workspaceId, (transaction) =>
    transaction.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, workspaceId)),
  );
  return workspace !== undefined;
}

async function grantsOf(account: Actor) {
  const clientId = randomUUID();
  await database.insert(oauthClients).values({ id: clientId, clientId, name: "Test Agent", redirectUris: ["http://127.0.0.1/callback"], referenceId: account.workspaceId });
  await connectApp(database, account, clientId, "full");
  const granted = { clientId, userId: account.userId, referenceId: account.workspaceId, scopes: ["openid"] };
  await database.insert(oauthConsents).values({ id: randomUUID(), ...granted });
  await database.insert(oauthRefreshTokens).values({ id: randomUUID(), token: randomUUID(), ...granted });
}

async function rowsLeftFor(userId: string, workspaceId: string) {
  const count = async (rows: Promise<unknown[]>) => (await rows).length;
  return {
    consents: await count(database.select({ id: oauthConsents.id }).from(oauthConsents).where(eq(oauthConsents.userId, userId))),
    refreshTokens: await count(database.select({ id: oauthRefreshTokens.id }).from(oauthRefreshTokens).where(eq(oauthRefreshTokens.userId, userId))),
    registeredClients: await count(database.select({ id: oauthClients.id }).from(oauthClients).where(eq(oauthClients.userId, userId))),
    sessions: await count(database.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, userId))),
    passwordAccounts: await count(database.select({ id: accounts.id }).from(accounts).where(eq(accounts.userId, userId))),
    verifications: await count(database.select({ id: verifications.id }).from(verifications).where(eq(verifications.value, userId))),
    confirmations: await count(
      inWorkspace(database, workspaceId, (transaction) =>
        transaction.select({ id: confirmations.id }).from(confirmations).where(eq(confirmations.userId, userId)),
      ),
    ),
  };
}

async function registeredClientAndPasswordResetOf(account: Actor) {
  const clientId = randomUUID();
  await database.insert(oauthClients).values({ id: clientId, clientId, name: "Own Agent", redirectUris: ["http://127.0.0.1/callback"], userId: account.userId });
  await database
    .insert(verifications)
    .values({ id: randomUUID(), identifier: `reset-password:${randomUUID()}`, value: account.userId, expiresAt: new Date(Date.now() + 3_600_000) });
  await database.update(users).set({ image: "https://example.com/ada.png", agreedToTermsAt: new Date("2026-12-01T10:00:00Z") }).where(eq(users.id, account.userId));
}

async function userRowOf(userId: string) {
  const [user] = await database
    .select({ name: users.name, email: users.email, emailVerified: users.emailVerified, image: users.image, agreedToTermsAt: users.agreedToTermsAt, deletedAt: users.deletedAt })
    .from(users)
    .where(eq(users.id, userId));
  return user!;
}

async function invitedAddressesIn(workspaceId: string) {
  const invited = await inWorkspace(database, workspaceId, (transaction) =>
    transaction.select({ email: invitations.email }).from(invitations).where(eq(invitations.workspaceId, workspaceId)),
  );
  return invited.map(({ email }) => email);
}

describe("deleteAccount", () => {
  let leaving: Account;
  let colleague: Account;
  let inColleaguesWorkspace: Actor;

  beforeAll(async () => {
    leaving = await signedUp("Ada");
    colleague = await signedUp("Grace");
    inColleaguesWorkspace = await joined(leaving, colleague.actor);
    const { id: clientId } = await addClient(database, colleague.actor, globex);
    const { id: projectId } = await addProject(database, colleague.actor, { clientId, name: "App", hourlyRate: { amount: 10000, currency: "EUR" } });
    const entry = await addTimeEntry(database, inColleaguesWorkspace, { projectId, date: "2026-12-01", duration: "2:00" });
    await inWorkspace(database, colleague.actor.workspaceId, (transaction) =>
      issueConfirmation(transaction, inColleaguesWorkspace, { action: "delete_time_entry", subjectId: entry.id, preview: entry }),
    );
    await grantsOf(inColleaguesWorkspace);
    await grantsOf(leaving.actor);
    await registeredClientAndPasswordResetOf(leaving.actor);
  }, 60_000);

  it("starts from an account with a grant, a session, a password, a reset link and a confirmation", async () => {
    const before = await rowsLeftFor(leaving.actor.userId, colleague.actor.workspaceId);
    expect(Object.keys(before).filter((kind) => before[kind as keyof typeof before] === 0)).toEqual([]);
  });

  it("lists the workspaces that go with the account", async () => {
    expect(await identity.accountDeletion(leaving.headers)).toEqual({
      email: leaving.email,
      deletedWorkspaces: [{ id: leaving.actor.workspaceId, name: "Ada Studio" }],
      blockingWorkspaces: [],
    });
  });

  it("refuses an email address that is not the account's", async () => {
    expect(await invalidFieldsOf(identity.deleteAccount(leaving.headers, { email: colleague.email }))).toEqual({
      email: `Type your email address, ${leaving.email}, to delete your account.`,
    });
    expect(await workspaceExists(leaving.actor.workspaceId)).toBe(true);
    expect((await identity.session(leaving.headers)).userId).toBe(leaving.actor.userId);
  });

  it("deletes the account and the workspaces it owned alone, and keeps a workspace it was only a member of", async () => {
    await identity.deleteAccount(leaving.headers, { email: ` ${leaving.email.toUpperCase()} ` });

    expect(await workspaceExists(leaving.actor.workspaceId)).toBe(false);
    expect(await workspaceExists(colleague.actor.workspaceId)).toBe(true);
    expect((await listTeam(database, colleague.actor)).members.map(({ userId }) => userId)).toEqual([colleague.actor.userId]);
    expect((await listUnbilledTime(database, colleague.actor)).entries.map(({ person }) => person)).toEqual(["Deleted user"]);
    expect(await invitedAddressesIn(colleague.actor.workspaceId)).not.toContain(leaving.email);
  });

  it("leaves the user row as an empty shell and no grant, session, password, reset link or confirmation behind", async () => {
    const shell = await userRowOf(leaving.actor.userId);

    expect(shell).toEqual({ name: "", email: expect.stringMatching(/^deleted-[\w-]+@deleted\.invalid$/), emailVerified: false, image: null, agreedToTermsAt: null, deletedAt: expect.any(Date) });
    expect(await rowsLeftFor(leaving.actor.userId, colleague.actor.workspaceId)).toEqual({
      consents: 0,
      refreshTokens: 0,
      registeredClients: 0,
      sessions: 0,
      passwordAccounts: 0,
      verifications: 0,
      confirmations: 0,
    });
  });

  it("ends the old session and the old password", async () => {
    await expect(identity.session(leaving.headers)).rejects.toThrow(Unauthenticated);
    await expect(identity.signIn({ email: leaving.email, password })).rejects.toThrow(InvalidCredentials);
  });

  it("frees the email address for a new account", async () => {
    const { actor } = await identity.signUp({ name: "Ada", email: leaving.email, password });
    expect(actor.userId).not.toBe(leaving.actor.userId);
  });
});

describe("deleteAccount of an owner with a team", () => {
  it("is refused while the account owns a workspace with other members", async () => {
    const owner = await signedUp("Linus");
    const member = await signedUp("Margaret");
    await joined(member, owner.actor);

    expect(await identity.accountDeletion(owner.headers)).toEqual({
      email: owner.email,
      deletedWorkspaces: [],
      blockingWorkspaces: [{ id: owner.actor.workspaceId, name: "Linus Studio" }],
    });
    await expect(identity.deleteAccount(owner.headers, { email: owner.email })).rejects.toThrow(
      new Forbidden("You own Linus Studio, which has other members. Hand the ownership to an admin or delete that workspace first."),
    );
    expect(await workspaceExists(owner.actor.workspaceId)).toBe(true);
    expect((await identity.session(owner.headers)).userId).toBe(owner.actor.userId);
  });

  it("goes once the ownership is handed over, and the workspace stays with its new owner", async () => {
    const owner = await signedUp("Barbara");
    const member = await signedUp("Frances");
    const asAdmin = await joined(member, owner.actor);
    await transferOwnership(database, owner.actor, asAdmin.userId);

    await identity.deleteAccount(owner.headers, { email: owner.email });

    expect(await workspaceExists(owner.actor.workspaceId)).toBe(true);
    expect(await workspaceExists(member.actor.workspaceId)).toBe(true);
    expect((await listTeam(database, { ...asAdmin, role: "owner" })).members.map(({ userId }) => userId)).toEqual([asAdmin.userId]);
  });
});

describe("the choices of where activity goes", () => {
  const activity = fakeActivitySource();
  const day = { date: "2026-12-18", timeZone: "Europe/Amsterdam" };

  async function approveABlock(member: Actor, time: string) {
    const client = await addClient(database, member, globex);
    const project = await addProject(database, member, { clientId: client.id, name: "Portal", hourlyRate: { amount: 9550, currency: "EUR" }, startsOn: "2026-12-01" });
    activity.connect(member.userId, [activityMoment({ at: `2026-12-18T${time}:00Z` }), activityMoment({ at: `2026-12-18T${time}:30Z` })]);
    const sources = { activity, calendar: null };
    const { suggestions: [block] } = await listActivitySuggestions(database, member, sources, day);
    await approveActivitySuggestion(database, member, sources, { ...day, id: block!.id, projectId: project.id });
  }

  function choicesOf(member: Actor) {
    return inWorkspace(database, member.workspaceId, async (transaction) => {
      await enterMemberUser(transaction, member.userId);
      return transaction.select().from(activityChoices);
    });
  }

  it("go with the account, also in a workspace the person left before, and stay for the others", async () => {
    const [ada, grace, alan] = [await signedUp("Ada"), await signedUp("Grace"), await signedUp("Alan")];
    const [atGrace, atAlan] = [await joined(ada, grace.actor), await joined(ada, alan.actor)];
    await approveABlock(atGrace, "08:00");
    await approveABlock(atAlan, "10:00");
    await approveABlock(grace.actor, "08:00");
    await leaveWorkspace(database, atAlan);
    expect([await choicesOf(atGrace), await choicesOf(atAlan)].map(({ length }) => length)).toEqual([1, 1]);

    await identity.deleteAccount(ada.headers, { email: ada.email });

    expect([await choicesOf(atGrace), await choicesOf(atAlan)]).toEqual([[], []]);
    expect(await choicesOf(grace.actor)).toHaveLength(1);
  });
});

describe("the choices of where calendar events go", () => {
  const calendar = fakeCalendar();
  const day = { date: "2026-12-18", timeZone: "Europe/Amsterdam" };

  async function approveARepeatingEvent(member: Actor, hour: string) {
    const client = await addClient(database, member, globex);
    const project = await addProject(database, member, { clientId: client.id, name: "Portal", hourlyRate: { amount: 9550, currency: "EUR" }, startsOn: "2026-12-01" });
    const event = calendarEvent({ title: "Weekly", seriesId: "weekly", startsAt: `2026-12-18T${hour}:00:00Z`, endsAt: `2026-12-18T${hour}:30:00Z` });
    calendar.connect(member.userId, [event]);
    await approveCalendarSuggestion(database, member, calendar, { ...day, eventId: event.id, projectId: project.id });
  }

  function choicesOf(member: Actor) {
    return inWorkspace(database, member.workspaceId, async (transaction) => {
      await enterMemberUser(transaction, member.userId);
      const choices = await transaction.select({ kind: calendarChoices.kind }).from(calendarChoices);
      return choices.map(({ kind }) => kind).sort();
    });
  }

  it("go with the account, also in a workspace the person left before, and stay for the others", async () => {
    const [ada, grace, alan] = [await signedUp("Ada"), await signedUp("Grace"), await signedUp("Alan")];
    const [atGrace, atAlan] = [await joined(ada, grace.actor), await joined(ada, alan.actor)];
    await approveARepeatingEvent(atGrace, "08");
    await approveARepeatingEvent(atAlan, "10");
    await approveARepeatingEvent(grace.actor, "08");
    await leaveWorkspace(database, atAlan);
    expect([await choicesOf(atGrace), await choicesOf(atAlan)]).toEqual([["series", "title"], ["series", "title"]]);

    await identity.deleteAccount(ada.headers, { email: ada.email });

    expect([await choicesOf(atGrace), await choicesOf(atAlan)]).toEqual([[], []]);
    expect(await choicesOf(grace.actor)).toEqual(["series", "title"]);
  });
});

describe("the gap questions a person ignored", () => {
  const activity = fakeActivitySource();
  const sources = { activity, calendar: null };
  const day = { date: "2026-12-18", timeZone: "Europe/Amsterdam" };

  async function ignoreAGap(member: Actor) {
    const client = await addClient(database, member, globex);
    const project = await addProject(database, member, { clientId: client.id, name: "Portal", hourlyRate: { amount: 9550, currency: "EUR" }, startsOn: "2026-12-01" });
    activity.connect(member.userId, []);
    await hourWithTimes(database, member, { projectId: project.id, startsAt: "2026-12-18T08:00:00Z", endsAt: "2026-12-18T08:30:00Z" });
    await hourWithTimes(database, member, { projectId: project.id, startsAt: "2026-12-18T11:00:00Z", endsAt: "2026-12-18T11:30:00Z" });
    const { suggestions: [gap] } = await listActivitySuggestions(database, member, sources, day);
    await ignoreActivitySuggestion(database, member, sources, { ...day, id: gap!.id });
  }

  function ignoredBy({ userId }: Actor) {
    return asMemberUser(database, userId, (transaction) => transaction.select().from(ignoredGaps));
  }

  it("go with the account, and stay for the others", async () => {
    const [ada, grace] = [await signedUp("Ada"), await signedUp("Grace")];
    await ignoreAGap(ada.actor);
    await ignoreAGap(grace.actor);
    expect(await ignoredBy(ada.actor)).toHaveLength(1);

    await identity.deleteAccount(ada.headers, { email: ada.email });

    expect(await ignoredBy(ada.actor)).toEqual([]);
    expect(await ignoredBy(grace.actor)).toHaveLength(1);
  });
});

describe("the machines of an account", () => {
  async function reportingMachine(owner: Actor) {
    const { token } = await addMachine(database, owner, { name: "Laptop", typesPrompts: true });
    const place = { kind: "repository", id: "acme/portal", name: "acme/portal" } as const;
    await reportAgentEvent(database, await machineOfToken(database, token), { agent: "Claude Code", sessionId: randomUUID(), kind: "prompt", at: new Date(), place, branch: "main" });
    return token;
  }

  function storedFor({ userId }: Actor) {
    return asMemberUser(database, userId, async (transaction) => ({
      machines: await transaction.$count(machines),
      events: await transaction.$count(agentEvents),
      bookings: await transaction.$count(agentSessionBookings),
    }));
  }

  async function bookTheSession(owner: Actor) {
    const day = { date: new Date().toISOString().slice(0, 10), timeZone: "UTC" };
    const [today] = await listAgentSessions(database, owner, day);
    await bookAgentSession(database, owner, { ...day, id: today!.sessions[0]!.id, ...(await projectWithTask(database, owner)) });
  }

  it("go with the account, with their tokens, events and booked sessions, and stay for the others", async () => {
    const [ada, grace] = [await signedUp("Ada"), await signedUp("Grace")];
    const [tokenOfAda, tokenOfGrace] = [await reportingMachine(ada.actor), await reportingMachine(grace.actor)];
    await bookTheSession(ada.actor);
    await bookTheSession(grace.actor);
    expect(await storedFor(ada.actor)).toEqual({ machines: 1, events: 1, bookings: 1 });

    await identity.deleteAccount(ada.headers, { email: ada.email });

    expect(await storedFor(ada.actor)).toEqual({ machines: 0, events: 0, bookings: 0 });
    await expect(machineOfToken(database, tokenOfAda)).rejects.toThrow(UnknownMachineToken);
    await expect(addMachine(database, ada.actor, { name: "Too late", typesPrompts: true })).rejects.toThrow(Unauthenticated);
    expect(await storedFor(grace.actor)).toEqual({ machines: 1, events: 1, bookings: 1 });
    expect(await machineOfToken(database, tokenOfGrace)).toMatchObject({ userId: grace.actor.userId });
  });
});

describe("the calendar links of an account", () => {
  const source = { read: async () => ({ outcome: "calendar", text: "" }) as const, nameIn: () => "Work", feedIn: () => ({ name: "Work", events: [] }) };
  const address = "https://calendar.example/work.ics";

  function linksOf({ userId }: Actor) {
    return asMemberUser(database, userId, (transaction) => transaction.$count(calendarLinks));
  }

  it("go with the account, and stay for the others", async () => {
    const [ada, grace] = [await signedUp("Ada"), await signedUp("Grace")];
    await addCalendarLink(database, ada.actor, source, address);
    await addCalendarLink(database, grace.actor, source, address);

    await identity.deleteAccount(ada.headers, { email: ada.email });

    expect(await linksOf(ada.actor)).toBe(0);
    expect(await linksOf(grace.actor)).toBe(1);
    await expect(addCalendarLink(database, ada.actor, source, address)).rejects.toThrow(Unauthenticated);
  });
});
