import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { api, expectInvalidInput, get, send, signUp } from "./api";

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

async function addTask(cookie: string, name: string, billable = true) {
  const response = await send("POST", "/v1/tasks", { name, billable }, cookie);
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string; name: string; billable: boolean; archived: boolean };
}

async function projectFor(cookie: string) {
  const client = (await (await send("POST", "/v1/clients", acme, cookie)).json()) as { id: string };
  const project = await send(
    "POST",
    "/v1/projects",
    { clientId: client.id, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" } },
    cookie,
  );
  return (await project.json()) as { id: string };
}

describe("/v1/tasks", () => {
  it("adds tasks, lists them by name and changes one", async () => {
    const { cookie } = await signUp();

    const meeting = await addTask(cookie, "Meeting");
    const design = await addTask(cookie, "Design", false);

    expect(meeting).toEqual({ id: expect.any(String), name: "Meeting", billable: true, archived: false });
    const changed = await send("PATCH", `/v1/tasks/${meeting.id}`, { name: "Meetings", billable: false }, cookie);
    expect(changed.status).toBe(200);
    expect(await changed.json()).toEqual({ id: meeting.id, name: "Meetings", billable: false, archived: false });
    const listed = await get("/v1/tasks", { cookie });
    expect(listed.status).toBe(200);
    expect(await listed.json()).toEqual({ tasks: [design, { id: meeting.id, name: "Meetings", billable: false, archived: false }] });
  });

  it.each([
    [{ name: " " }, { name: "A task needs a name." }],
    [{ billable: "yes" }, { billable: expect.any(String) }],
  ])("refuses the task %j with a message for that field", async (change, fields) => {
    const { cookie } = await signUp();

    await expectInvalidInput(await send("POST", "/v1/tasks", { name: "Design", billable: true, ...change }, cookie), fields);
  });

  it("neither shows nor changes the tasks of another workspace", async () => {
    const theirs = await signUp();
    const task = await addTask(theirs.cookie, "Secret");
    const { cookie } = await signUp();

    const changed = await send("PATCH", `/v1/tasks/${task.id}`, { billable: false }, cookie);

    expect(await (await get("/v1/tasks", { cookie })).json()).toEqual({ tasks: [] });
    expect(changed.status).toBe(404);
    expect(await changed.json()).toEqual({ error: "There is no such task." });
  });

  it("archives a task, which is listed last and can no longer be chosen, and unarchives it", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const design = await addTask(cookie, "Design");
    const support = await addTask(cookie, "Support");
    await send("PUT", `/v1/projects/${project.id}/tasks`, { taskIds: [design.id] }, cookie);

    const archived = await send("POST", `/v1/tasks/${design.id}/archive`, undefined, cookie);

    expect(archived.status).toBe(200);
    expect(await archived.json()).toEqual({ ...design, archived: true });
    expect(await (await get("/v1/tasks", { cookie })).json()).toEqual({ tasks: [support, { ...design, archived: true }] });
    await expectInvalidInput(
      await send(
        "POST",
        "/v1/time-entries",
        { projectId: project.id, taskId: design.id, date: "2026-12-04", duration: "1" },
        cookie,
      ),
      { taskId: "This task is archived and can no longer be chosen." },
    );
    const unarchived = await send("POST", `/v1/tasks/${design.id}/unarchive`, undefined, cookie);
    expect(unarchived.status).toBe(200);
    expect(await unarchived.json()).toEqual(design);
  });

  it("deletes a task no time entry uses and refuses to delete a used one", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const unused = await addTask(cookie, "Typo");
    const used = await addTask(cookie, "Design");
    await send("PUT", `/v1/projects/${project.id}/tasks`, { taskIds: [unused.id, used.id] }, cookie);
    await send("POST", "/v1/time-entries", { projectId: project.id, taskId: used.id, date: "2026-12-04", duration: "1" }, cookie);

    const deleted = await send("DELETE", `/v1/tasks/${unused.id}`, undefined, cookie);
    const refused = await send("DELETE", `/v1/tasks/${used.id}`, undefined, cookie);

    expect(deleted.status).toBe(204);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: "This task is used by time entries and cannot be deleted. Archive it instead.",
    });
    expect(await (await get("/v1/tasks", { cookie })).json()).toEqual({ tasks: [used] });
  });

  it("neither archives nor deletes the tasks of another workspace", async () => {
    const theirs = await signUp();
    const task = await addTask(theirs.cookie, "Secret");
    const { cookie } = await signUp();

    for (const [method, path] of [
      ["POST", `/v1/tasks/${task.id}/archive`],
      ["POST", `/v1/tasks/${task.id}/unarchive`],
      ["DELETE", `/v1/tasks/${task.id}`],
    ] as const) {
      const response = await send(method, path, undefined, cookie);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "There is no such task." });
    }
    expect(await (await get("/v1/tasks", { cookie: theirs.cookie })).json()).toEqual({ tasks: [task] });
  });

  it("refuses a visitor without a session", async () => {
    expect((await api.request("/v1/tasks")).status).toBe(401);
    expect((await send("POST", "/v1/tasks", { name: "Design", billable: true })).status).toBe(401);
    expect((await send("PATCH", `/v1/tasks/${randomUUID()}`, { billable: false })).status).toBe(401);
    expect((await send("POST", `/v1/tasks/${randomUUID()}/archive`, undefined)).status).toBe(401);
    expect((await send("POST", `/v1/tasks/${randomUUID()}/unarchive`, undefined)).status).toBe(401);
    expect((await send("DELETE", `/v1/tasks/${randomUUID()}`, undefined)).status).toBe(401);
    expect((await send("PUT", `/v1/projects/${randomUUID()}/tasks`, { taskIds: [] })).status).toBe(401);
  });
});

describe("/v1/projects/{id}/tasks", () => {
  it("chooses the tasks available on a project, which a time entry can then have", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const design = await addTask(cookie, "Design");
    const support = await addTask(cookie, "Support");

    const chosen = await send("PUT", `/v1/projects/${project.id}/tasks`, { taskIds: [design.id] }, cookie);

    expect(chosen.status).toBe(200);
    expect(await chosen.json()).toMatchObject({ id: project.id, tasks: [design] });
    const entry = await send(
      "POST",
      "/v1/time-entries",
      { projectId: project.id, taskId: design.id, date: "2026-12-04", duration: "1" },
      cookie,
    );
    expect(entry.status).toBe(201);
    expect(await entry.json()).toMatchObject({ task: design });
    await expectInvalidInput(
      await send(
        "POST",
        "/v1/time-entries",
        { projectId: project.id, taskId: support.id, date: "2026-12-04", duration: "1" },
        cookie,
      ),
      { taskId: "Choose a task that is available on this project." },
    );
  });

  it("refuses tasks of another workspace and projects of another workspace", async () => {
    const theirs = await signUp();
    const theirProject = await projectFor(theirs.cookie);
    const theirTask = await addTask(theirs.cookie, "Secret");
    const { cookie } = await signUp();
    const project = await projectFor(cookie);

    await expectInvalidInput(await send("PUT", `/v1/projects/${project.id}/tasks`, { taskIds: [theirTask.id] }, cookie), {
      taskIds: "Choose tasks of this workspace.",
    });
    const changed = await send("PUT", `/v1/projects/${theirProject.id}/tasks`, { taskIds: [] }, cookie);
    expect(changed.status).toBe(404);
  });
});

describe("/v1/projects/{id}/tasks/{taskId}/rates", () => {
  it("gives a task on a project its own rate from a start date on, which an entry on that task then gets", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const design = await addTask(cookie, "Design");
    await send("PUT", `/v1/projects/${project.id}/tasks`, { taskIds: [design.id] }, cookie);

    const added = await send(
      "POST",
      `/v1/projects/${project.id}/tasks/${design.id}/rates`,
      { hourlyRate: { amount: 11000, currency: "EUR" }, startsOn: "2026-10-01" },
      cookie,
    );

    expect(added.status).toBe(201);
    expect(await added.json()).toMatchObject({
      id: project.id,
      taskRates: [
        { task: { id: design.id, name: "Design" }, hourlyRate: { amount: 11000, currency: "EUR" }, startsOn: "2026-10-01" },
      ],
    });
    const entry = await send(
      "POST",
      "/v1/time-entries",
      { projectId: project.id, taskId: design.id, date: "2026-10-20", duration: "1" },
      cookie,
    );
    expect(await entry.json()).toMatchObject({ hourlyRate: { amount: 11000, currency: "EUR" } });
  });

  it("refuses a negative rate and an invalid start date with a message for each field", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const design = await addTask(cookie, "Design");
    await send("PUT", `/v1/projects/${project.id}/tasks`, { taskIds: [design.id] }, cookie);

    const response = await send(
      "POST",
      `/v1/projects/${project.id}/tasks/${design.id}/rates`,
      { hourlyRate: { amount: -1, currency: "EUR" }, startsOn: "2026-13-01" },
      cookie,
    );

    await expectInvalidInput(response, {
      hourlyRate: "An hourly rate cannot be negative.",
      startsOn: "A rate needs a start date, such as 2026-12-04.",
    });
  });

  it("refuses a task that is not available on the project, and a project of another workspace", async () => {
    const theirs = await signUp();
    const theirProject = await projectFor(theirs.cookie);
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const design = await addTask(cookie, "Design");
    const body = { hourlyRate: { amount: 11000, currency: "EUR" } };

    const unavailable = await send("POST", `/v1/projects/${project.id}/tasks/${design.id}/rates`, body, cookie);
    const ofOtherWorkspace = await send("POST", `/v1/projects/${theirProject.id}/tasks/${design.id}/rates`, body, cookie);

    expect(unavailable.status).toBe(404);
    expect(await unavailable.json()).toEqual({ error: "There is no such task." });
    expect(ofOtherWorkspace.status).toBe(404);
    expect(await ofOtherWorkspace.json()).toEqual({ error: "There is no such project." });
  });

  it("refuses a visitor without a session", async () => {
    const path = `/v1/projects/${randomUUID()}/tasks/${randomUUID()}/rates`;
    expect((await send("POST", path, { hourlyRate: { amount: 1, currency: "EUR" } })).status).toBe(401);
  });
});
