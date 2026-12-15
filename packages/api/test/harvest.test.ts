import { HarvestCredentialsRefused, ImportSourceUnavailable } from "@huygen/domain";
import { describe, expect, it } from "vitest";
import { harvestAccount } from "../src/harvest";

const base = "https://harvest.example/v2";
const credentials = { token: "a-secret-harvest-token", accountId: "123456" };

interface Request {
  url: string;
  headers: Headers;
}

function timeEntry(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    spent_date: "2026-11-02",
    user: { id: 7, name: "Robin" },
    client: { id: 101, name: "Acme" },
    project: { id: 201, name: "Website" },
    task: { id: 301, name: "Design" },
    hours: 2.11,
    rounded_hours: 2.25,
    notes: "Homepage",
    is_running: false,
    billable: true,
    billable_rate: 95.5,
    ...overrides,
  };
}

function fakeHarvest(pages: Record<string, unknown>, status = 200) {
  const requests: Request[] = [];
  const fetchImplementation = (async (url: string, init: RequestInit) => {
    requests.push({ url, headers: new Headers(init.headers) });
    if (status !== 200) return new Response("{}", { status });
    const path = url.slice(base.length);
    const page = pages[path];
    if (!page) return new Response("{}", { status: 404 });
    return Response.json(page);
  }) as unknown as typeof fetch;
  return { fetchImplementation, requests };
}

function onePage<Key extends string>(key: Key, records: unknown[]) {
  return { [key]: records, links: { next: null } };
}

function account(entries: Record<string, unknown>) {
  return {
    "/users/me": { id: 7, first_name: "Robin" },
    "/clients?per_page=2000": onePage("clients", [
      { id: 101, name: "Acme", currency: "EUR", address: "Keizersgracht 1" },
      { id: 102, name: "Nippon", currency: "JPY", address: null },
    ]),
    "/projects?per_page=2000": onePage("projects", [
      { id: 201, name: "Website", client: { id: 101, name: "Acme", currency: "EUR" }, hourly_rate: 95.5 },
      { id: 202, name: "App", client: { id: 102, name: "Nippon", currency: "JPY" }, hourly_rate: null },
    ]),
    "/tasks?per_page=2000": onePage("tasks", [
      { id: 301, name: "Design", billable_by_default: true },
      { id: 302, name: "Admin", billable_by_default: false },
    ]),
    ...entries,
  };
}

const entriesOfUser7 = "/time_entries?per_page=2000&user_id=7";

describe("harvestAccount", () => {
  it("fetches clients, projects, tasks and the token user's time entries in one shape", async () => {
    const harvest = fakeHarvest(
      account({
        [entriesOfUser7]: onePage("time_entries", [
          timeEntry(401),
          timeEntry(402, { project: { id: 202 }, client: { id: 102 }, task: { id: 302 }, billable: false, billable_rate: null, notes: null, hours: 0.5 }),
          timeEntry(403, { project: { id: 202 }, client: { id: 102 }, billable_rate: 12000 }),
        ]),
      }),
    );

    expect(await harvestAccount(harvest.fetchImplementation, base)(credentials)).toEqual({
      clients: [
        { sourceId: "101", name: "Acme", currency: "EUR" },
        { sourceId: "102", name: "Nippon", currency: "JPY" },
      ],
      projects: [
        { sourceId: "201", clientSourceId: "101", name: "Website", hourlyRate: { amount: 9550, currency: "EUR" } },
        { sourceId: "202", clientSourceId: "102", name: "App", hourlyRate: null },
      ],
      tasks: [
        { sourceId: "301", name: "Design", billable: true },
        { sourceId: "302", name: "Admin", billable: false },
      ],
      timeEntries: [
        { sourceId: "401", projectSourceId: "201", taskSourceId: "301", date: "2026-11-02", minutes: 127, note: "Homepage", hourlyRate: { amount: 9550, currency: "EUR" } },
        { sourceId: "402", projectSourceId: "202", taskSourceId: "302", date: "2026-11-02", minutes: 30, note: null, hourlyRate: { amount: 0, currency: "JPY" } },
        { sourceId: "403", projectSourceId: "202", taskSourceId: "301", date: "2026-11-02", minutes: 127, note: "Homepage", hourlyRate: { amount: 12000, currency: "JPY" } },
      ],
    });
  });

  it("sends the token and account id on every request and asks only for the token user's time", async () => {
    const harvest = fakeHarvest(account({ [entriesOfUser7]: onePage("time_entries", []) }));

    await harvestAccount(harvest.fetchImplementation, base)(credentials);

    expect(harvest.requests.map(({ url }) => url.slice(base.length))).toEqual([
      "/users/me",
      "/clients?per_page=2000",
      "/projects?per_page=2000",
      "/tasks?per_page=2000",
      entriesOfUser7,
    ]);
    for (const { headers } of harvest.requests) {
      expect(headers.get("authorization")).toBe("Bearer a-secret-harvest-token");
      expect(headers.get("harvest-account-id")).toBe("123456");
      expect(headers.get("user-agent")).toMatch(/^Huygen/);
    }
  });

  it("follows the next page links", async () => {
    const harvest = fakeHarvest(
      account({
        [entriesOfUser7]: { time_entries: [timeEntry(401)], links: { next: `${base}/time_entries?cursor=b&per_page=2000&user_id=7` } },
        "/time_entries?cursor=b&per_page=2000&user_id=7": onePage("time_entries", [timeEntry(402)]),
      }),
    );

    const { timeEntries } = await harvestAccount(harvest.fetchImplementation, base)(credentials);

    expect(timeEntries.map((entry) => entry.sourceId)).toEqual(["401", "402"]);
  });

  it("never sends the token to a next page link on another host", async () => {
    const harvest = fakeHarvest(
      account({
        [entriesOfUser7]: { time_entries: [timeEntry(401)], links: { next: "https://elsewhere.example/v2/time_entries?page=2" } },
      }),
    );

    await expect(harvestAccount(harvest.fetchImplementation, base)(credentials)).rejects.toBeInstanceOf(ImportSourceUnavailable);
    expect(harvest.requests.map(({ url }) => url)).not.toContain("https://elsewhere.example/v2/time_entries?page=2");
  });

  it("skips a running timer, time without a duration, time over 24 hours and time on a project it did not get", async () => {
    const harvest = fakeHarvest(
      account({
        [entriesOfUser7]: onePage("time_entries", [
          timeEntry(401, { is_running: true }),
          timeEntry(402, { hours: 0 }),
          timeEntry(403),
          timeEntry(404, { project: { id: 299 } }),
          timeEntry(405, { hours: 24 }),
          timeEntry(406, { hours: 24.01 }),
        ]),
      }),
    );

    const { timeEntries } = await harvestAccount(harvest.fetchImplementation, base)(credentials);

    expect(timeEntries.map((entry) => entry.sourceId)).toEqual(["403", "405"]);
  });

  it("reports Harvest as unavailable when it answers with something other than JSON", async () => {
    const notJson = (async () => new Response("<html>Maintenance</html>", { status: 200, headers: { "content-type": "text/html" } })) as unknown as typeof fetch;

    await expect(harvestAccount(notJson, base)(credentials)).rejects.toBeInstanceOf(ImportSourceUnavailable);
  });

  it.each([401, 403])("reports a token or account id that Harvest refuses with %i", async (status) => {
    await expect(harvestAccount(fakeHarvest({}, status).fetchImplementation, base)(credentials)).rejects.toBeInstanceOf(
      HarvestCredentialsRefused,
    );
  });

  it("reports Harvest as unavailable when it fails or cannot be reached", async () => {
    await expect(harvestAccount(fakeHarvest({}, 503).fetchImplementation, base)(credentials)).rejects.toBeInstanceOf(
      ImportSourceUnavailable,
    );
    const unreachable = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    await expect(harvestAccount(unreachable, base)(credentials)).rejects.toBeInstanceOf(ImportSourceUnavailable);
  });

  it("uses the official Harvest API unless it is given another address", async () => {
    const harvest = fakeHarvest({});

    await harvestAccount(harvest.fetchImplementation)(credentials).catch(() => undefined);

    expect(harvest.requests[0]!.url).toBe("https://api.harvestapp.com/v2/users/me");
  });
});
