import { randomUUID } from "node:crypto";
import { auditRecords, closeDatabase, createDatabase, inWorkspace } from "@huygen/db";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { createIdentity, type Actor } from "../identity/identity";
import { recordAudit } from "./record-audit";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

let actor: Actor;

beforeAll(async () => {
  actor = (await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })).actor;
  await inWorkspace(database, actor.workspaceId, (transaction) =>
    recordAudit(transaction, actor, { action: "time_entry.added", subjectId: randomUUID(), before: null, after: {} }),
  );
});

describe("the audit log is append-only", () => {
  it("refuses to change a record", async () => {
    const changing = inWorkspace(database, actor.workspaceId, (transaction) =>
      transaction.update(auditRecords).set({ after: { forged: true } }),
    );

    await expect(changing).rejects.toMatchObject({ cause: { message: expect.stringMatching(/permission denied/) } });
  });

  it("refuses to delete a record", async () => {
    const deleting = inWorkspace(database, actor.workspaceId, (transaction) => transaction.delete(auditRecords));

    await expect(deleting).rejects.toMatchObject({ cause: { message: expect.stringMatching(/permission denied/) } });
  });
});
