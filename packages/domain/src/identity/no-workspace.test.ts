import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { sessionHeaders, testIdentityOptions } from "../../test/identity";
import { invalidFieldsOf } from "../../test/invalid-input";
import { fakeEmailTransport } from "../billing/fake-email-transport";
import { createIdentity, NoWorkspace, Unauthenticated, type Actor } from "./identity";
import { inviteColleague, listTeam } from "./invitations";
import { leaveWorkspace, removeMember } from "./team-changes";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const password = "correct horse battery";
const transport = fakeEmailTransport({ sendingAddress: "invitations@huygen.example" });
const sending = { transport, appUrl: "https://huygen.example" };

function uniqueEmail() {
  return `${randomUUID()}@example.com`;
}

function latestTokenTo(address: string) {
  const token = transport
    .sentEmails()
    .filter(({ to }) => to.includes(address))
    .at(-1)
    ?.text.match(/\/invitations\/([\w-]+)/)?.[1];
  if (!token) throw new Error(`No invitation was emailed to ${address}`);
  return token;
}

async function owner() {
  return (await identity.signUp({ name: "Ada Lovelace", email: uniqueEmail(), password })).actor;
}

async function invitedColleague(workspaceOwner: Actor) {
  const email = uniqueEmail();
  await inviteColleague(database, workspaceOwner, { email, role: "member" }, sending);
  const { actor } = await identity.signUpThroughInvitation({ token: latestTokenTo(email), name: "Grace Hopper", email, password });
  return { actor, email };
}

async function removedColleague() {
  const workspaceOwner = await owner();
  const { actor, email } = await invitedColleague(workspaceOwner);
  await removeMember(database, workspaceOwner, actor.userId);
  return { actor, email };
}

describe("a person whose only membership ended", () => {
  it("signs in into a session without a workspace", async () => {
    const { actor, email } = await removedColleague();

    const { session, sessionCookies } = await identity.signIn({ email, password });

    const withoutWorkspace = { userId: actor.userId, email, workspaceId: null, role: null };
    expect(session).toEqual(withoutWorkspace);
    expect(await identity.session(sessionHeaders(sessionCookies))).toEqual(withoutWorkspace);
  });

  it("is told they are no longer in a workspace, not to sign in", async () => {
    const { email } = await removedColleague();
    const { sessionCookies } = await identity.signIn({ email, password });

    const refusal = identity.authenticate(sessionHeaders(sessionCookies));

    await expect(refusal).rejects.toThrow(NoWorkspace);
    await expect(refusal).rejects.toThrow(
      "You are no longer in a workspace. Create a workspace of your own, or open an invitation link to join one.",
    );
  });

  it("is told the same after leaving their only workspace", async () => {
    const { actor, email } = await invitedColleague(await owner());
    await leaveWorkspace(database, actor);
    const { sessionCookies } = await identity.signIn({ email, password });

    await expect(identity.authenticate(sessionHeaders(sessionCookies))).rejects.toThrow(NoWorkspace);
  });

  it("creates a workspace of their own and becomes its owner", async () => {
    const { actor, email } = await removedColleague();
    const headers = sessionHeaders((await identity.signIn({ email, password })).sessionCookies);

    const created = await identity.createWorkspace(headers, { name: "Hopper Consulting" });

    expect(created).toEqual({ userId: actor.userId, email, workspaceId: expect.any(String), role: "owner" });
    expect(await identity.authenticate(headers)).toEqual(created);
    expect(await identity.session(headers)).toEqual(created);
  });

  it("joins a workspace through an invitation link", async () => {
    const { actor, email } = await removedColleague();
    const headers = sessionHeaders((await identity.signIn({ email, password })).sessionCookies);
    const other = await owner();
    await inviteColleague(database, other, { email, role: "admin" }, sending);

    const joined = await identity.acceptInvitation(headers, latestTokenTo(email));

    expect(joined).toEqual({ userId: actor.userId, email, workspaceId: other.workspaceId, role: "admin" });
    expect(await identity.authenticate(headers)).toEqual(joined);
  });
});

describe("the session", () => {
  it("names the workspace and role of a member", async () => {
    const { actor, sessionCookies } = await identity.signUp({ name: "Ada Lovelace", email: uniqueEmail(), password });

    expect(await identity.session(sessionHeaders(sessionCookies))).toEqual(actor);
  });

  it("refuses a visitor without a session", async () => {
    await expect(identity.session(new Headers())).rejects.toThrow(Unauthenticated);
  });
});

describe("signing up", () => {
  it("keeps the name, so the team shows the owner by it", async () => {
    const actor = (await identity.signUp({ name: "  Ada Lovelace  ", email: uniqueEmail(), password })).actor;

    expect((await listTeam(database, actor)).members).toEqual([expect.objectContaining({ userId: actor.userId, name: "Ada Lovelace" })]);
  });

  it("asks for a name", async () => {
    expect(await invalidFieldsOf(identity.signUp({ name: " ", email: uniqueEmail(), password }))).toEqual({ name: "Enter your name." });
  });
});
