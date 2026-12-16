import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { api, expectInvalidInput, get, send, signUp } from "./api";

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

async function projectFor(cookie: string, name = "Website", amount = 9550) {
  const client = (await (await send("POST", "/v1/clients", acme, cookie)).json()) as { id: string };
  const project = await send(
    "POST",
    "/v1/projects",
    { clientId: client.id, name, hourlyRate: { amount, currency: "EUR" } },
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
      minutesBeforeRun: 0,
      startsAt: null,
      note: "Kick-off",
      person: { id: expect.any(String), name: expect.any(String) },
      project: { id: project.id, name: "Website", client: project.client },
      hourlyRate: { amount: 9550, currency: "EUR" },
      task: null,
      onInvoice: false,
      invoicedElsewhere: null,
      source: "api",
      sourceApp: null,
    });

    const changed = await send(
      "PUT",
      `/v1/time-entries/${entry.id}`,
      { projectId: project.id, date: "2026-12-03", duration: "2:15", note: null },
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

  it("moves an entry to another project, which gives it that project's rate", async () => {
    const { cookie } = await signUp();
    const wrong = await projectFor(cookie, "Website", 9550);
    const right = await projectFor(cookie, "Intranet", 12000);
    const entry = (await (
      await send("POST", "/v1/time-entries", { projectId: wrong.id, date: "2026-12-04", duration: "1" }, cookie)
    ).json()) as { id: string };

    const moved = await send(
      "PUT",
      `/v1/time-entries/${entry.id}`,
      { projectId: right.id, date: "2026-12-04", duration: "1" },
      cookie,
    );

    expect(moved.status).toBe(200);
    expect(await moved.json()).toMatchObject({
      project: { id: right.id, name: "Intranet", client: right.client },
      hourlyRate: { amount: 12000, currency: "EUR" },
    });
  });

  it("refuses to move an entry to a project of another workspace, as if that project does not exist", async () => {
    const theirs = await projectFor((await signUp()).cookie);
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const entry = (await (
      await send("POST", "/v1/time-entries", { projectId: project.id, date: "2026-12-04", duration: "1" }, cookie)
    ).json()) as { id: string };

    const response = await send(
      "PUT",
      `/v1/time-entries/${entry.id}`,
      { projectId: theirs.id, date: "2026-12-04", duration: "1" },
      cookie,
    );

    await expectInvalidInput(response, { projectId: "A time entry needs a project." });
  });

  it("refuses a change with an invalid duration, with a message for that field", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const entry = (await (
      await send("POST", "/v1/time-entries", { projectId: project.id, date: "2026-12-04", duration: "1" }, cookie)
    ).json()) as { id: string };

    const response = await send(
      "PUT",
      `/v1/time-entries/${entry.id}`,
      { projectId: project.id, date: "2026-12-04", duration: "0" },
      cookie,
    );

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
    const changed = await send(
      "PUT",
      `/v1/time-entries/${entry.id}`,
      { projectId: project.id, date: "2026-12-04", duration: "8" },
      ours.cookie,
    );
    const deleted = await send("DELETE", `/v1/time-entries/${entry.id}`, undefined, ours.cookie);

    expect(await listed.json()).toEqual({ days: [] });
    expect(changed.status).toBe(404);
    expect(await changed.json()).toEqual({ error: "There is no such time entry." });
    expect(deleted.status).toBe(404);
    expect((await (await get("/v1/time-entries", { cookie: theirs.cookie })).json()) as unknown).toMatchObject({
      days: [{ entries: [{ id: entry.id, durationMinutes: 60 }] }],
    });
  });

  it("stores whether an entry came from the REST API or the web app", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const details = { projectId: project.id, date: "2026-12-04", duration: "1" };

    const throughApi = await send("POST", "/v1/time-entries", details, cookie);
    const fromWebApp = await api.request("/v1/time-entries", {
      method: "POST",
      headers: { "content-type": "application/json", cookie, "x-huygen-client": "web" },
      body: JSON.stringify(details),
    });

    expect(await throughApi.json()).toMatchObject({ source: "api", sourceApp: null });
    expect(await fromWebApp.json()).toMatchObject({ source: "web", sourceApp: null });
  });

  it("refuses a visitor without a session", async () => {
    expect((await api.request("/v1/time-entries")).status).toBe(401);
    expect((await send("POST", "/v1/time-entries", {})).status).toBe(401);
    expect((await send("PUT", `/v1/time-entries/${randomUUID()}`, {
        projectId: randomUUID(),
        date: "2026-12-04",
        duration: "1",
      })).status).toBe(401);
    expect((await send("DELETE", `/v1/time-entries/${randomUUID()}`, undefined)).status).toBe(401);
  });
});

describe("/v1/time-entries/week", () => {
  it("shows the week of a date with a row per project and task, a cell per day and totals", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const entry = (await (
      await send("POST", "/v1/time-entries", { projectId: project.id, date: "2026-12-02", duration: "1:30" }, cookie)
    ).json()) as { id: string };

    const response = await get("/v1/time-entries/week?date=2026-12-03", { cookie });

    expect(response.status).toBe(200);
    const cells = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"].map(
      (date) =>
        date === "2026-12-02"
          ? { date, totalMinutes: 90, editable: true, entry: { id: entry.id, note: null } }
          : { date, totalMinutes: 0, editable: true, entry: null },
    );
    expect(await response.json()).toEqual({
      days: cells.map(({ date, totalMinutes }) => ({ date, totalMinutes })),
      previousWeek: "2026-11-23",
      nextWeek: "2026-12-07",
      totalMinutes: 90,
      rows: [{ person: { id: expect.any(String), name: expect.any(String) }, project: { id: project.id, name: "Website", client: project.client }, task: null, cells, totalMinutes: 90 }],
    });
  });

  it("refuses a date that is not a calendar date", async () => {
    const { cookie } = await signUp();

    await expectInvalidInput(await get("/v1/time-entries/week?date=2026-02-30", { cookie }), {
      date: "Enter a date in the week, such as 2026-12-04.",
    });
  });

  it("refuses a visitor without a session", async () => {
    expect((await get("/v1/time-entries/week?date=2026-12-03")).status).toBe(401);
  });
});
