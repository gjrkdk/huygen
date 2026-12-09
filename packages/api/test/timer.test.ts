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
  return (await project.json()) as { id: string; client: { id: string; name: string } };
}

describe("/v1/timer", () => {
  it("starts a timer, shows it running in every session and stops it", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    expect(await (await get("/v1/timer", { cookie })).json()).toEqual({ timer: null });

    const started = await send("POST", "/v1/timer", { projectId: project.id, date: "2026-12-04", note: "Kick-off" }, cookie);

    expect(started.status).toBe(201);
    const running = (await started.json()) as { id: string; startsAt: string };
    expect(running).toEqual({
      id: expect.any(String),
      date: "2026-12-04",
      durationMinutes: null,
      startsAt: expect.any(String),
      note: "Kick-off",
      project: { id: project.id, name: "Website", client: project.client },
      hourlyRate: { amount: 9550, currency: "EUR" },
      task: null,
      onInvoice: false,
    });
    expect(Date.now() - Date.parse(running.startsAt)).toBeLessThan(60_000);
    expect(await (await get("/v1/timer", { cookie })).json()).toEqual({ timer: running });
    expect(await (await get("/v1/time-entries", { cookie })).json()).toEqual({
      days: [{ date: "2026-12-04", totalMinutes: 0, entries: [running] }],
    });

    const stopped = await send("POST", "/v1/timer/stop", undefined, cookie);

    expect(stopped.status).toBe(200);
    expect(await stopped.json()).toEqual({ ...running, durationMinutes: 1 });
    expect(await (await get("/v1/timer", { cookie })).json()).toEqual({ timer: null });
  });

  it("stops the running timer when another one starts", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const first = (await (await send("POST", "/v1/timer", { projectId: project.id, date: "2026-12-04" }, cookie)).json()) as {
      id: string;
    };

    const second = (await (
      await send("POST", "/v1/timer", { projectId: project.id, date: "2026-12-04", note: "Next" }, cookie)
    ).json()) as { id: string };

    expect(await (await get("/v1/timer", { cookie })).json()).toMatchObject({ timer: { id: second.id } });
    expect(await (await get("/v1/time-entries", { cookie })).json()).toMatchObject({
      days: [{ entries: [{ id: first.id, durationMinutes: 1 }, { id: second.id, durationMinutes: null }] }],
    });
  });

  it("refuses a stop when no timer runs", async () => {
    const { cookie } = await signUp();

    const response = await send("POST", "/v1/timer/stop", undefined, cookie);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "No timer is running." });
  });

  it("refuses to give a running entry a duration", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const running = (await (await send("POST", "/v1/timer", { projectId: project.id, date: "2026-12-04" }, cookie)).json()) as {
      id: string;
    };

    const response = await send(
      "PUT",
      `/v1/time-entries/${running.id}`,
      { projectId: project.id, date: "2026-12-04", duration: "1" },
      cookie,
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "This time entry is running. Stop the timer before you change it." });
  });

  it.each([
    [{ projectId: "" }, { projectId: "A time entry needs a project." }],
    [{ date: "today" }, { date: "A time entry needs a date, such as 2026-12-04." }],
    [{ date: undefined }, { date: expect.any(String) }],
  ])("refuses the start %j with a message for that field", async (change, fields) => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);

    const response = await send("POST", "/v1/timer", { projectId: project.id, date: "2026-12-04", ...change }, cookie);

    await expectInvalidInput(response, fields);
  });

  it("refuses a visitor without a session", async () => {
    expect((await api.request("/v1/timer")).status).toBe(401);
    expect((await send("POST", "/v1/timer", {})).status).toBe(401);
    expect((await send("POST", "/v1/timer/stop", undefined)).status).toBe(401);
  });
});
