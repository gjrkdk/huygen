import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { invalidFieldsOf } from "../../test/invalid-input";
import { listAuditRecords } from "../audit/list-audit-records";
import { Forbidden, createIdentity, type Actor } from "./identity";
import { changeInvoiceRounding, getInvoiceRounding } from "./invoice-rounding";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

async function signUp() {
  return (await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })).actor;
}

describe("getInvoiceRounding", () => {
  it("rounds nothing in a new workspace", async () => {
    const actor = await signUp();

    expect(await getInvoiceRounding(database, actor)).toEqual({ stepMinutes: null, direction: "up" });
  });
});

describe("changeInvoiceRounding", () => {
  it.each([
    [6, "up"],
    [15, "nearest"],
    [30, "up"],
    [null, "nearest"],
  ] as const)("saves a step of %s minutes rounded %s", async (stepMinutes, direction) => {
    const actor = await signUp();

    const saved = await changeInvoiceRounding(database, actor, { stepMinutes, direction });

    expect(saved).toEqual({ stepMinutes, direction });
    expect(await getInvoiceRounding(database, actor)).toEqual(saved);
  });

  it("writes the rounding before and after a change to the audit log", async () => {
    const actor = await signUp();

    await changeInvoiceRounding(database, actor, { stepMinutes: 15, direction: "nearest" });

    const records = await listAuditRecords(database, actor, actor.workspaceId);
    expect(records).toEqual([
      expect.objectContaining({
        action: "workspace.invoice_rounding_changed",
        actorUserId: actor.userId,
        before: { stepMinutes: null, direction: "up" },
        after: { stepMinutes: 15, direction: "nearest" },
      }),
    ]);
  });

  it("refuses a step other than 6, 15 or 30 minutes and a direction other than up or nearest", async () => {
    const actor = await signUp();

    expect(await invalidFieldsOf(changeInvoiceRounding(database, actor, { stepMinutes: 10, direction: "down" }))).toEqual({
      stepMinutes: "Choose no rounding or a step of 6, 15 or 30 minutes.",
      direction: "Choose to round up or to the nearest step.",
    });
    expect(await getInvoiceRounding(database, actor)).toEqual({ stepMinutes: null, direction: "up" });
  });

  it("refuses a member, who may not change the workspace", async () => {
    const owner = await signUp();
    const member: Actor = { ...owner, role: "member" };

    await expect(changeInvoiceRounding(database, member, { stepMinutes: 15, direction: "up" })).rejects.toThrow(Forbidden);
    expect(await getInvoiceRounding(database, owner)).toEqual({ stepMinutes: null, direction: "up" });
  });

  it("leaves another workspace's rounding untouched", async () => {
    const ours = await signUp();
    const theirs = await signUp();

    await changeInvoiceRounding(database, ours, { stepMinutes: 30, direction: "up" });

    expect(await getInvoiceRounding(database, theirs)).toEqual({ stepMinutes: null, direction: "up" });
  });
});
