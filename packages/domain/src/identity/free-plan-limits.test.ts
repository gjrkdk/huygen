import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { fakeEmailTransport } from "../billing/fake-email-transport";
import { addClient } from "../tracking/add-client";
import type { ClientDetails } from "../tracking/client";
import { createIdentity, type Actor } from "./identity";
import { FreePlanLimitReached } from "./free-plan-limits";
import { dayInMilliseconds } from "../calendar-date";
import { inviteColleague } from "./invitations";
import { fakeBillingPort } from "./fake-billing-port";
import { keepSubscription } from "./subscription";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const onTheFreePlan = { billing: true, now: new Date(Date.now() + 31 * dayInMilliseconds) };
const onThePaidPlan = { billing: true };
const withoutBilling = { billing: false, now: onTheFreePlan.now };

const sending = { transport: fakeEmailTransport(), appUrl: "https://huygen.example" };

const acme: ClientDetails = { name: "Acme", street: "Main Street 1", postalCode: "1011 AB", city: "Amsterdam", country: "NL" };

async function signUp() {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  return actor;
}

async function paying(owner: Actor) {
  const billing = fakeBillingPort();
  const subscriptionId = `sub_${randomUUID()}`;
  billing.keep({
    id: subscriptionId,
    customerId: "cus_Q1",
    workspaceId: owner.workspaceId,
    status: "active",
    interval: "month",
    quantity: 1,
    currentPeriodEnd: new Date(Date.now() + 40 * dayInMilliseconds),
    cancelAt: null,
    pricePerMember: { amount: 900, currency: "EUR" },
  });
  await keepSubscription(database, billing, { eventId: `evt_${randomUUID()}`, subscriptionId, workspaceId: owner.workspaceId });
}

async function withClients(actor: Actor, count: number) {
  for (let index = 0; index < count; index++) await addClient(database, actor, { ...acme, name: `Client ${index + 1}` });
}

describe("the client limit of the free plan", () => {
  it("allows a second client on the free plan", async () => {
    const owner = await signUp();
    await withClients(owner, 1);

    await expect(addClient(database, owner, acme, undefined, onTheFreePlan)).resolves.toMatchObject({ name: "Acme" });
  });

  it("refuses a third client on the free plan, naming the limit and telling the owner to upgrade", async () => {
    const owner = await signUp();
    await withClients(owner, 2);

    const refusal = addClient(database, owner, acme, undefined, onTheFreePlan);

    await expect(refusal).rejects.toThrow(FreePlanLimitReached);
    await expect(refusal).rejects.toMatchObject({
      limit: "clients",
      canUpgrade: true,
      message: "The free plan has at most 2 clients. Adding another client needs the paid plan: upgrade on the plan page in the settings.",
    });
  });

  it("allows a third client once free access ended to a workspace that pays", async () => {
    const owner = await signUp();
    await withClients(owner, 2);
    await paying(owner);

    await expect(addClient(database, owner, acme, undefined, onTheFreePlan)).resolves.toMatchObject({ name: "Acme" });
  });

  it("tells an admin that the owner can upgrade", async () => {
    const owner = await signUp();
    await withClients(owner, 2);
    const admin: Actor = { ...owner, role: "admin" };

    await expect(addClient(database, admin, acme, undefined, onTheFreePlan)).rejects.toMatchObject({
      limit: "clients",
      canUpgrade: false,
      message: "The free plan has at most 2 clients. Adding another client needs the paid plan: the owner of the workspace can upgrade on the plan page in the settings.",
    });
  });

  it("allows a third client on the paid plan and without billing", async () => {
    const owner = await signUp();
    await withClients(owner, 2);

    await expect(addClient(database, owner, acme, undefined, onThePaidPlan)).resolves.toMatchObject({ name: "Acme" });
    await expect(addClient(database, owner, acme, undefined, withoutBilling)).resolves.toMatchObject({ name: "Acme" });
  });
});

describe("the member limit of the free plan", () => {
  it("refuses inviting a colleague on the free plan, where the owner is the only member", async () => {
    const owner = await signUp();
    const invitation = { email: `${randomUUID()}@example.com`, role: "member" as const };

    const refusal = inviteColleague(database, owner, invitation, { ...sending, billing: true }, onTheFreePlan.now);

    await expect(refusal).rejects.toThrow(FreePlanLimitReached);
    await expect(refusal).rejects.toMatchObject({
      limit: "members",
      message: "The free plan has one member, the owner. Inviting a colleague needs the paid plan: upgrade on the plan page in the settings.",
    });
    expect(sending.transport.sentEmails().filter(({ to }) => to.includes(invitation.email))).toEqual([]);
  });

  it("tells an admin that the owner can upgrade", async () => {
    const owner = await signUp();
    const admin: Actor = { ...owner, role: "admin" };

    await expect(inviteColleague(database, admin, { email: `${randomUUID()}@example.com`, role: "member" }, { ...sending, billing: true }, onTheFreePlan.now)).rejects.toMatchObject({
      limit: "members",
      canUpgrade: false,
      message: "The free plan has one member, the owner. Inviting a colleague needs the paid plan: the owner of the workspace can upgrade on the plan page in the settings.",
    });
  });

  it("allows inviting a colleague on the paid plan and without billing", async () => {
    const owner = await signUp();

    await expect(inviteColleague(database, owner, { email: `${randomUUID()}@example.com`, role: "member" }, { ...sending, billing: true })).resolves.toMatchObject({ role: "member" });
    await expect(
      inviteColleague(database, owner, { email: `${randomUUID()}@example.com`, role: "admin" }, { ...sending, billing: false }, onTheFreePlan.now),
    ).resolves.toMatchObject({ role: "admin" });
  });
});
