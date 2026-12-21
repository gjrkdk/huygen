import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { Forbidden, createIdentity, type Actor } from "./identity";
import { BillingNotConfigured, getWorkspacePlan, planOf } from "./workspace-plan";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const day = 24 * 60 * 60 * 1000;

async function signUp() {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  return actor;
}

function daysFromNow(days: number) {
  return new Date(Date.now() + days * day);
}

describe("getWorkspacePlan", () => {
  it("gives a new workspace the paid plan with the same 29 whole days of free access left that Stripe Checkout shows", async () => {
    const owner = await signUp();

    const plan = await getWorkspacePlan(database, owner, { billing: true });

    expect(plan).toMatchObject({ plan: "paid", daysOfFreeAccessLeft: 29 });
    expect(plan.freeAccessUntil.getTime() - Date.now()).toBeGreaterThan(30 * day - 60_000);
  });

  it("counts only whole days, as Stripe Checkout does", async () => {
    const owner = await signUp();

    const plan = await getWorkspacePlan(database, owner, { billing: true, now: daysFromNow(10.5) });

    expect(plan).toMatchObject({ plan: "paid", daysOfFreeAccessLeft: 19 });
  });

  it("shows 1 day while less than a whole day of free access is left", async () => {
    const owner = await signUp();

    const plan = await getWorkspacePlan(database, owner, { billing: true, now: daysFromNow(29.5) });

    expect(plan).toMatchObject({ plan: "paid", daysOfFreeAccessLeft: 1 });
  });

  it("gives the free plan once the free access date has passed", async () => {
    const owner = await signUp();

    const plan = await getWorkspacePlan(database, owner, { billing: true, now: daysFromNow(31) });

    expect(plan).toMatchObject({ plan: "free", daysOfFreeAccessLeft: 0 });
  });

  it("shows the plan to admins but not to members", async () => {
    const owner = await signUp();
    const admin: Actor = { ...owner, role: "admin" };
    const member: Actor = { ...owner, role: "member" };

    expect((await getWorkspacePlan(database, admin, { billing: true })).plan).toBe("paid");
    await expect(getWorkspacePlan(database, member, { billing: true })).rejects.toThrow(Forbidden);
    await expect(getWorkspacePlan(database, member, { billing: true })).rejects.toThrow("Only the owner and admins see the plan.");
  });

  it("gives a new workspace as many days of free access as the server sets, none included", async () => {
    const { actor } = await createIdentity(database, { ...testIdentityOptions, freeAccessDays: 0 }).signUp({
      name: "Ada Lovelace",
      email: `${randomUUID()}@example.com`,
      password: "correct horse battery",
    });

    expect(await getWorkspacePlan(database, actor, { billing: true })).toMatchObject({ plan: "free", daysOfFreeAccessLeft: 0 });
  });

  it("does not exist without billing", async () => {
    const owner = await signUp();

    await expect(getWorkspacePlan(database, owner, { billing: false })).rejects.toThrow(BillingNotConfigured);
  });
});

describe("planOf", () => {
  const now = new Date("2027-03-01T12:00:00Z");
  const before = new Date("2027-03-01T11:59:59Z");
  const after = new Date("2027-03-01T12:00:01Z");

  it("is paid while the free access date is in the future, whatever the subscription", () => {
    expect(planOf({ freeAccessUntil: after, subscriptionStatus: null }, now)).toBe("paid");
    expect(planOf({ freeAccessUntil: after, subscriptionStatus: "canceled" }, now)).toBe("paid");
  });

  it("is paid after the free access date while the subscription is active, trialing or past due", () => {
    expect(planOf({ freeAccessUntil: before, subscriptionStatus: "active" }, now)).toBe("paid");
    expect(planOf({ freeAccessUntil: before, subscriptionStatus: "trialing" }, now)).toBe("paid");
    expect(planOf({ freeAccessUntil: before, subscriptionStatus: "past_due" }, now)).toBe("paid");
  });

  it("is free after the free access date without a subscription that counts", () => {
    expect(planOf({ freeAccessUntil: before, subscriptionStatus: null }, now)).toBe("free");
    expect(planOf({ freeAccessUntil: now, subscriptionStatus: null }, now)).toBe("free");
    expect(planOf({ freeAccessUntil: before, subscriptionStatus: "canceled" }, now)).toBe("free");
    expect(planOf({ freeAccessUntil: before, subscriptionStatus: "unpaid" }, now)).toBe("free");
    expect(planOf({ freeAccessUntil: before, subscriptionStatus: "incomplete" }, now)).toBe("free");
  });
});
