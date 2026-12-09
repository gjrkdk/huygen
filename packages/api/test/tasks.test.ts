import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { api, expectInvalidInput, get, send, signUp } from "./api";

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

async function addTask(cookie: string, name: string, billable = true) {
  const response = await send("POST", "/v1/tasks", { name, billable }, cookie);
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string; name: string; billable: boolean };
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

    expect(meeting).toEqual({ id: expect.any(String), name: "Meeting", billable: true });
    const changed = await send("PATCH", `/v1/tasks/${meeting.id}`, { name: "Meetings", billable: false }, cookie);
    expect(changed.status).toBe(200);
    expect(await changed.json()).toEqual({ id: meeting.id, name: "Meetings", billable: false });
    const listed = await get("/v1/tasks", { cookie });
    expect(listed.status).toBe(200);
    expect(await listed.json()).toEqual({ tasks: [design, { id: meeting.id, name: "Meetings", billable: false }] });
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

  it("refuses a visitor without a session", async () => {
    expect((await api.request("/v1/tasks")).status).toBe(401);
    expect((await send("POST", "/v1/tasks", { name: "Design", billable: true })).status).toBe(401);
    expect((await send("PATCH", `/v1/tasks/${randomUUID()}`, { billable: false })).status).toBe(401);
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
