import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { api, expectInvalidInput, get, send, signUp } from "./api";

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

async function projectFor(cookie: string) {
  const client = (await (await send("POST", "/v1/clients", acme, cookie)).json()) as { id: string };
  const project = await send(
    "POST",
    "/v1/projects",
    { clientId: client.id, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" } },
    cookie,
  );
  return (await project.json()) as { id: string; name: string; client: { id: string; name: string } };
}

describe("/v1/time-entries", () => {
  it("adds an entry, lists it per day, changes it and deletes it", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);

    const added = await send(
      "POST",
      "/v1/time-entries",
      { projectId: project.id, date: "2026-12-04", duration: "1.5", note: "Kick-off" },
      cookie,
    );

    expect(added.status).toBe(201);
    const entry = (await added.json()) as { id: string };
    expect(entry).toEqual({
      id: expect.any(String),
      date: "2026-12-04",
      durationMinutes: 90,
      note: "Kick-off",
      project: { id: project.id, name: "Website", client: project.client },
      hourlyRate: { amount: 9550, currency: "EUR" },
      onInvoice: false,
    });

    const changed = await send(
      "PUT",
      `/v1/time-entries/${entry.id}`,
      { date: "2026-12-03", duration: "2:15", note: null },
      cookie,
    );

    expect(changed.status).toBe(200);
    const changedEntry = { ...entry, date: "2026-12-03", durationMinutes: 135, note: null };
    expect(await changed.json()).toEqual(changedEntry);
    const listed = await get("/v1/time-entries", { cookie });
    expect(listed.status).toBe(200);
    expect(await listed.json()).toEqual({ days: [{ date: "2026-12-03", totalMinutes: 135, entries: [changedEntry] }] });

    const deleted = await send("DELETE", `/v1/time-entries/${entry.id}`, undefined, cookie);

    expect(deleted.status).toBe(204);
    expect(await (await get("/v1/time-entries", { cookie })).json()).toEqual({ days: [] });
  });

  it.each([
    [{ duration: "0" }, { duration: "A duration must be more than zero." }],
    [{ duration: "-1:00" }, { duration: "A duration must be more than zero." }],
    [{ duration: "soon" }, { duration: "Enter a duration such as 1:30 or 1.5." }],
    [{ date: "2026-02-30" }, { date: "A time entry needs a date, such as 2026-12-04." }],
    [{ projectId: "" }, { projectId: "A time entry needs a project." }],
    [{ duration: 1.5 }, { duration: expect.any(String) }],
  ])("refuses the entry %j with a message for that field", async (change, fields) => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);

    const response = await send(
      "POST",
      "/v1/time-entries",
      { projectId: project.id, date: "2026-12-04", duration: "1", ...change },
      cookie,
    );

    await expectInvalidInput(response, fields);
  });

  it("refuses a change with an invalid duration, with a message for that field", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const entry = (await (
      await send("POST", "/v1/time-entries", { projectId: project.id, date: "2026-12-04", duration: "1" }, cookie)
    ).json()) as { id: string };

    const response = await send("PUT", `/v1/time-entries/${entry.id}`, { date: "2026-12-04", duration: "0" }, cookie);

    await expectInvalidInput(response, { duration: "A duration must be more than zero." });
  });

  it("neither shows, changes nor deletes the entries of another workspace", async () => {
    const theirs = await signUp();
    const project = await projectFor(theirs.cookie);
    const entry = (await (
      await send("POST", "/v1/time-entries", { projectId: project.id, date: "2026-12-04", duration: "1" }, theirs.cookie)
    ).json()) as { id: string };
    const ours = await signUp();

    const listed = await get("/v1/time-entries", { cookie: ours.cookie });
    const changed = await send("PUT", `/v1/time-entries/${entry.id}`, { date: "2026-12-04", duration: "8" }, ours.cookie);
    const deleted = await send("DELETE", `/v1/time-entries/${entry.id}`, undefined, ours.cookie);

    expect(await listed.json()).toEqual({ days: [] });
    expect(changed.status).toBe(404);
    expect(await changed.json()).toEqual({ error: "There is no such time entry." });
    expect(deleted.status).toBe(404);
    expect((await (await get("/v1/time-entries", { cookie: theirs.cookie })).json()) as unknown).toMatchObject({
      days: [{ entries: [{ id: entry.id, durationMinutes: 60 }] }],
    });
  });

  it("refuses a visitor without a session", async () => {
    expect((await api.request("/v1/time-entries")).status).toBe(401);
    expect((await send("POST", "/v1/time-entries", {})).status).toBe(401);
    expect((await send("PUT", `/v1/time-entries/${randomUUID()}`, { date: "2026-12-04", duration: "1" })).status).toBe(401);
    expect((await send("DELETE", `/v1/time-entries/${randomUUID()}`, undefined)).status).toBe(401);
  });
});
