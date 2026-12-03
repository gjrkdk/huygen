import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { getStatus } from "./get-status";

const database = createDatabase(inject("databaseUrl"));
afterAll(() => closeDatabase(database));

describe("getStatus", () => {
  it("reports when the database answered", async () => {
    const before = Date.now();

    const status = await getStatus(database);

    expect(status.databaseAnsweredAt).toBeInstanceOf(Date);
    expect(status.databaseAnsweredAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(status.databaseAnsweredAt.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it("fails when the database cannot be reached", async () => {
    const unreachable = createDatabase("postgres://huygen:huygen@localhost:1/postgres");

    await expect(getStatus(unreachable)).rejects.toThrow();

    await closeDatabase(unreachable);
  });
});
