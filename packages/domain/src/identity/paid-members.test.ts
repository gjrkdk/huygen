import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { sessionHeaders, testIdentityOptions } from "../../test/identity";
import { colleagueOf } from "../../test/members";
import { listAuditRecords } from "../audit/list-audit-records";
import { fakeEmailTransport } from "../billing/fake-email-transport";
import type { Subscription } from "./billing-port";
import { deleteWorkspace } from "./delete-workspace";
import { billingRefusal, fakeBillingPort, type FakeBillingPort } from "./fake-billing-port";
import { createIdentity, type Actor } from "./identity";
import { getWorkspace } from "./get-workspace";
import { inviteColleague, listTeam } from "./invitations";
import { keepSubscription } from "./subscription";
import { leaveWorkspace, removeMember } from "./team-changes";

const database = createDatabase(inject("databaseUrl"));
afterAll(() => closeDatabase(database));

const password = "correct horse battery";

const transport = fakeEmailTransport({ sendingAddress: "invitations@huygen.example" });

function latestTokenTo(address: string) {
  const link = transport
    .sentEmails()
    .filter(({ to }) => to.includes(address))
    .at(-1)
    ?.text.match(/https:\/\/huygen\.example\/invitations\/[\w-]+/)?.[0];
  if (!link) throw new Error(`No invitation link was emailed to ${address}`);
  return link.split("/").pop()!;
}

function withBilling() {
  const billing = fakeBillingPort();
  return { billing, identity: createIdentity(database, { ...testIdentityOptions, billing }) };
}

async function signUp(identity: ReturnType<typeof createIdentity>) {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password });
  return actor;
}

async function subscribed(billing: FakeBillingPort, owner: Actor, changes: Partial<Subscription> = {}) {
  const subscription: Subscription = {
    id: `sub_${randomUUID()}`,
    customerId: "cus_Q1",
    workspaceId: owner.workspaceId,
    status: "active",
    interval: "month",
    quantity: 1,
    currentPeriodEnd: new Date("2027-01-20T12:00:00Z"),
    cancelAt: null,
    pricePerMember: { amount: 900, currency: "EUR" },
    ...changes,
  };
  billing.keep(subscription);
  await keepSubscription(database, billing, { eventId: `evt_${randomUUID()}`, subscriptionId: subscription.id, workspaceId: owner.workspaceId });
  return subscription;
}

async function auditActionsOn(owner: Actor, subjectId: string) {
  return (await listAuditRecords(database, owner, subjectId)).map(({ action }) => action);
}

async function invite(owner: Actor, email = `${randomUUID()}@example.com`) {
  await inviteColleague(database, owner, { email, role: "member" }, { transport, appUrl: "https://huygen.example" });
  return { email, token: latestTokenTo(email) };
}

describe("accepting an invitation", () => {
  it("sets the quantity of the subscription to the active members, owner included", async () => {
    const { billing, identity } = withBilling();
    const owner = await signUp(identity);
    const subscription = await subscribed(billing, owner);
    const { email, token } = await invite(owner);

    await identity.signUpThroughInvitation({ token, name: "Grace Hopper", email, password });

    expect(billing.quantityChanges).toEqual([{ subscriptionId: subscription.id, quantity: 2 }]);
  });

  it("counts a member who signs in through the invitation, or accepts it while signed in", async () => {
    const { billing, identity } = withBilling();
    const owner = await signUp(identity);
    const subscription = await subscribed(billing, owner);
    const first = await identity.signUp({ name: "Grace Hopper", email: `${randomUUID()}@example.com`, password });
    const second = await identity.signUp({ name: "Alan Turing", email: `${randomUUID()}@example.com`, password });

    await identity.signInThroughInvitation({ token: (await invite(owner, first.actor.email)).token, email: first.actor.email, password });
    await identity.acceptInvitation(sessionHeaders(second.sessionCookies), (await invite(owner, second.actor.email)).token);

    expect(billing.quantityChanges).toEqual([
      { subscriptionId: subscription.id, quantity: 2 },
      { subscriptionId: subscription.id, quantity: 3 },
    ]);
  });

  it("does not count pending invitations", async () => {
    const { billing, identity } = withBilling();
    const owner = await signUp(identity);
    const subscription = await subscribed(billing, owner);
    const { email, token } = await invite(owner);
    await invite(owner);

    await identity.signUpThroughInvitation({ token, name: "Grace Hopper", email, password });

    expect(billing.quantityChanges).toEqual([{ subscriptionId: subscription.id, quantity: 2 }]);
  });

  it("sends nothing for a workspace without a subscription, or with one that ended", async () => {
    const { billing, identity } = withBilling();
    const free = await signUp(identity);
    const ended = await signUp(identity);
    await subscribed(billing, ended, { status: "canceled" });
    for (const owner of [free, ended]) {
      const { email, token } = await invite(owner);
      await identity.signUpThroughInvitation({ token, name: "Grace Hopper", email, password });
    }

    expect(billing.quantityChanges).toEqual([]);
  });

  it("sends nothing without billing configured", async () => {
    const billing = fakeBillingPort();
    const identity = createIdentity(database, testIdentityOptions);
    const owner = await signUp(identity);
    await subscribed(billing, owner);
    const { email, token } = await invite(owner);

    await identity.signUpThroughInvitation({ token, name: "Grace Hopper", email, password });

    expect(billing.quantityChanges).toEqual([]);
  });
});

describe("when the billing provider refuses", () => {
  it("keeps the invitation open and the person out of the workspace", async () => {
    const { billing, identity } = withBilling();
    const owner = await signUp(identity);
    await subscribed(billing, owner);
    const { email, token } = await invite(owner);
    billing.refuse();

    await expect(identity.signUpThroughInvitation({ token, name: "Grace Hopper", email, password })).rejects.toThrow(billingRefusal);

    const team = await listTeam(database, owner);
    expect(team.members.map((member) => member.email)).toEqual([owner.email]);
    expect(team.invitations.map((invitation) => invitation.email)).toEqual([email]);
    expect(await auditActionsOn(owner, team.invitations[0]!.id)).toEqual(["workspace.member_invited"]);
  });

  it("keeps a member who is removed or leaves, without an audit record", async () => {
    const { billing, identity } = withBilling();
    const owner = await signUp(identity);
    await subscribed(billing, owner, { quantity: 3 });
    const removed = await colleagueOf(database, identity, owner);
    const leaving = await colleagueOf(database, identity, owner);
    billing.refuse();

    await expect(removeMember(database, owner, removed.userId, { billing })).rejects.toThrow(billingRefusal);
    await expect(leaveWorkspace(database, leaving, { billing })).rejects.toThrow(billingRefusal);

    const team = await listTeam(database, owner);
    expect(team.members.map((member) => member.userId).sort()).toEqual([owner.userId, removed.userId, leaving.userId].sort());
    for (const member of team.members) expect(await auditActionsOn(owner, member.id)).toEqual([]);
  });

  it("keeps the workspace that was to be deleted", async () => {
    const { billing, identity } = withBilling();
    const owner = await signUp(identity);
    await subscribed(billing, owner);
    billing.refuse();

    await expect(deleteWorkspace(database, owner, { name: "Unnamed workspace" }, billing)).rejects.toThrow(billingRefusal);

    expect((await getWorkspace(database, owner)).id).toBe(owner.workspaceId);
  });

  it("keeps the account that was to be deleted, with its workspace", async () => {
    const { billing, identity } = withBilling();
    const email = `${randomUUID()}@example.com`;
    const { actor: owner, sessionCookies } = await identity.signUp({ name: "Ada Lovelace", email, password });
    await subscribed(billing, owner);
    billing.refuse();

    await expect(identity.deleteAccount(sessionHeaders(sessionCookies), { email })).rejects.toThrow(billingRefusal);

    expect(await identity.authenticate(sessionHeaders(sessionCookies))).toMatchObject({ workspaceId: owner.workspaceId, role: "owner" });
  });
});

describe("removing a member and leaving", () => {
  it("sets the quantity of the subscription to the members who stay", async () => {
    const { billing, identity } = withBilling();
    const owner = await signUp(identity);
    const subscription = await subscribed(billing, owner, { quantity: 3 });
    const removed = await colleagueOf(database, identity, owner);
    const leaving = await colleagueOf(database, identity, owner);

    await removeMember(database, owner, removed.userId, { billing });
    await leaveWorkspace(database, leaving, { billing });

    expect(billing.quantityChanges).toEqual([
      { subscriptionId: subscription.id, quantity: 2 },
      { subscriptionId: subscription.id, quantity: 1 },
    ]);
  });

  it("sends nothing for removing or leaving without billing configured", async () => {
    const { billing, identity } = withBilling();
    const owner = await signUp(identity);
    await subscribed(billing, owner, { quantity: 3 });
    const removed = await colleagueOf(database, identity, owner);
    const leaving = await colleagueOf(database, identity, owner);

    await removeMember(database, owner, removed.userId);
    await leaveWorkspace(database, leaving, { billing: null });

    expect(billing.quantityChanges).toEqual([]);
  });
});

describe("deleting a workspace", () => {
  it("cancels its subscription", async () => {
    const { billing, identity } = withBilling();
    const owner = await signUp(identity);
    const subscription = await subscribed(billing, owner, { status: "past_due" });

    await deleteWorkspace(database, owner, { name: "Unnamed workspace" }, billing);

    expect(billing.cancellations).toEqual([subscription.id]);
  });

  it("cancels nothing without a subscription, with one that ended or without billing configured", async () => {
    const { billing, identity } = withBilling();
    const free = await signUp(identity);
    const ended = await signUp(identity);
    await subscribed(billing, ended, { status: "canceled" });
    const unconfigured = await signUp(identity);
    await subscribed(billing, unconfigured);

    await deleteWorkspace(database, free, { name: "Unnamed workspace" }, billing);
    await deleteWorkspace(database, ended, { name: "Unnamed workspace" }, billing);
    await deleteWorkspace(database, unconfigured, { name: "Unnamed workspace" });

    expect(billing.cancellations).toEqual([]);
  });
});

describe("deleting an account", () => {
  it("cancels the subscription of each workspace it owns alone", async () => {
    const { billing, identity } = withBilling();
    const email = `${randomUUID()}@example.com`;
    const { actor: owner, sessionCookies } = await identity.signUp({ name: "Ada Lovelace", email, password });
    const subscription = await subscribed(billing, owner);

    await identity.deleteAccount(sessionHeaders(sessionCookies), { email });

    expect(billing.cancellations).toEqual([subscription.id]);
  });

  it("takes a member off the subscription of each workspace they leave", async () => {
    const { billing, identity } = withBilling();
    const owner = await signUp(identity);
    const subscription = await subscribed(billing, owner, { quantity: 2 });
    const { email, token } = await invite(owner);
    const { sessionCookies } = await identity.signUpThroughInvitation({ token, name: "Grace Hopper", email, password });

    await identity.deleteAccount(sessionHeaders(sessionCookies), { email });

    expect(billing.quantityChanges.at(-1)).toEqual({ subscriptionId: subscription.id, quantity: 1 });
    expect(billing.cancellations).toEqual([]);
  });
});
