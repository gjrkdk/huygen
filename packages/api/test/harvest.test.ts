import { HarvestCredentialsRefused, ImportSourceUnavailable } from "@huygen/domain";
import { describe, expect, it } from "vitest";
import { harvestAccount } from "../src/harvest";

const base = "https://harvest.example/v2";
const credentials = { token: "a-secret-harvest-token", accountId: "123456" };

interface Request {
  url: string;
  headers: Headers;
}

type Answer = unknown | (() => Response);

function timeEntry(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    spent_date: "2026-11-02",
    user: { id: 7, name: "Robin Admin" },
    client: { id: 101, name: "Acme", currency: "EUR" },
    project: { id: 201, name: "Website" },
    task: { id: 301, name: "Design" },
    hours: 2.11,
    rounded_hours: 2.25,
    notes: "Homepage",
    is_running: false,
    billable: true,
    billable_rate: 95.5,
    is_billed: false,
    invoice: null,
    ...overrides,
  };
}

function fakeHarvest(pages: Record<string, Answer>, status = 200) {
  const requests: Request[] = [];
  const fetchImplementation = (async (url: string, init: RequestInit) => {
    requests.push({ url, headers: new Headers(init.headers) });
    if (status !== 200) return new Response("{}", { status });
    const page = pages[url.slice(base.length)];
    if (page === undefined) return new Response("{}", { status: 404 });
    if (typeof page === "function") return (page as () => Response)();
    if (typeof page === "number") return new Response("{}", { status: page });
    return Response.json(page);
  }) as unknown as typeof fetch;
  return { fetchImplementation, requests };
}

function onePage<Key extends string>(key: Key, records: unknown[]) {
  return { [key]: records, links: { next: null } };
}

const allEntries = "/time_entries?per_page=2000";
const invoicesPath = "/invoices?per_page=2000";
const entriesOfUser7 = "/time_entries?per_page=2000&user_id=7";

function project(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name: `Project ${id}`,
    client: { id: 101, name: "Acme", currency: "EUR" },
    is_active: true,
    is_billable: true,
    is_fixed_fee: false,
    bill_by: "Project",
    hourly_rate: 95.5,
    ...overrides,
  };
}

function adminAccount(overrides: Record<string, Answer> = {}) {
  return {
    "/users/me": { id: 7, first_name: "Robin", last_name: "Admin", access_roles: ["administrator"], default_hourly_rate: 100 },
    "/users?per_page=2000": onePage("users", [
      { id: 7, first_name: "Robin", last_name: "Admin", default_hourly_rate: 100 },
      { id: 8, first_name: "Sam", last_name: "Member", default_hourly_rate: 80 },
    ]),
    "/clients?per_page=2000": onePage("clients", [
      { id: 101, name: "Acme", currency: "EUR", is_active: true },
      { id: 102, name: "Nippon", currency: "JPY", is_active: false },
    ]),
    "/projects?per_page=2000": onePage("projects", [
      project(201, { name: "Website" }),
      project(202, { name: "App", client: { id: 102, name: "Nippon", currency: "JPY" }, hourly_rate: null, bill_by: "Tasks", is_active: false }),
    ]),
    "/tasks?per_page=2000": onePage("tasks", [
      { id: 301, name: "Design", billable_by_default: true },
      { id: 302, name: "Admin", billable_by_default: false },
      { id: 303, name: "Unused", billable_by_default: false },
    ]),
    "/task_assignments?per_page=2000": onePage("task_assignments", [
      { project: { id: 201 }, task: { id: 301 }, billable: true, hourly_rate: 110 },
      { project: { id: 201 }, task: { id: 302 }, billable: false, hourly_rate: null },
      { project: { id: 202 }, task: { id: 301 }, billable: true, hourly_rate: 12000 },
    ]),
    "/user_assignments?per_page=2000": onePage("user_assignments", []),
    [allEntries]: onePage("time_entries", []),
    [invoicesPath]: onePage("invoices", []),
    ...overrides,
  };
}

function memberAccount(overrides: Record<string, Answer> = {}) {
  return {
    "/users/me": { id: 7, first_name: "Robin", last_name: "Member", access_roles: ["member"], default_hourly_rate: 90 },
    "/users/me/project_assignments?per_page=2000": onePage("project_assignments", [
      {
        project: { id: 201, name: "Website" },
        client: { id: 101, name: "Acme", currency: "EUR" },
        use_default_rates: true,
        hourly_rate: 70,
        task_assignments: [
          { task: { id: 301, name: "Design" }, billable: true, hourly_rate: 110 },
          { task: { id: 302, name: "Admin" }, billable: false, hourly_rate: null },
        ],
      },
      {
        project: { id: 202, name: "App" },
        client: { id: 102, name: "Nippon", currency: "JPY" },
        use_default_rates: false,
        hourly_rate: 12000,
        task_assignments: [{ task: { id: 301, name: "Design" }, billable: false, hourly_rate: null }],
      },
    ]),
    [entriesOfUser7]: onePage("time_entries", []),
    [invoicesPath]: 403,
    ...overrides,
  };
}

const noWait = async () => undefined;

function fetchWith(harvest: ReturnType<typeof fakeHarvest>, wait: (milliseconds: number) => Promise<void> = noWait) {
  return harvestAccount(harvest.fetchImplementation, base, wait)(credentials);
}

describe("harvestAccount with an admin token", () => {
  it("fetches the account with every person's time, archived clients and projects as normal ones", async () => {
    const harvest = fakeHarvest(
      adminAccount({
        [allEntries]: onePage("time_entries", [
          timeEntry(401),
          timeEntry(402, { user: { id: 8 }, project: { id: 202 }, client: { id: 102, currency: "JPY" }, billable_rate: 12000 }),
        ]),
      }),
    );

    const data = await fetchWith(harvest);

    expect(data.people).toEqual([
      { sourceId: "7", name: "Robin Admin" },
      { sourceId: "8", name: "Sam Member" },
    ]);
    expect(data.person).toBe("7");
    expect(data.clients).toEqual([
      { sourceId: "101", name: "Acme", currency: "EUR" },
      { sourceId: "102", name: "Nippon", currency: "JPY" },
    ]);
    expect(data.projects.map(({ sourceId, name }) => ({ sourceId, name }))).toEqual([
      { sourceId: "201", name: "Website" },
      { sourceId: "202", name: "App" },
    ]);
    expect(data.timeEntries).toEqual([
      { sourceId: "401", projectSourceId: "201", taskSourceId: "301", personSourceId: "7", date: "2026-11-02", minutes: 127, note: "Homepage", hourlyRate: { amount: 9550, currency: "EUR" } },
      { sourceId: "402", projectSourceId: "202", taskSourceId: "301", personSourceId: "8", date: "2026-11-02", minutes: 127, note: "Homepage", hourlyRate: { amount: 12000, currency: "JPY" } },
    ]);
  });

  it("asks for everyone's time entries, task and user assignments with the token and account id", async () => {
    const harvest = fakeHarvest(adminAccount());

    await fetchWith(harvest);

    expect(harvest.requests.map(({ url }) => url.slice(base.length))).toEqual([
      "/users/me",
      "/users?per_page=2000",
      "/clients?per_page=2000",
      "/projects?per_page=2000",
      "/tasks?per_page=2000",
      "/task_assignments?per_page=2000",
      "/user_assignments?per_page=2000",
      allEntries,
      invoicesPath,
    ]);
    for (const { headers } of harvest.requests) {
      expect(headers.get("authorization")).toBe("Bearer a-secret-harvest-token");
      expect(headers.get("harvest-account-id")).toBe("123456");
      expect(headers.get("user-agent")).toMatch(/^Huygen/);
    }
  });

  it("gives projects and their tasks the rate of the project's bill by setting", async () => {
    const harvest = fakeHarvest(
      adminAccount({
        "/projects?per_page=2000": onePage("projects", [
          project(201, { name: "By project", bill_by: "Project", hourly_rate: 95.5 }),
          project(202, { name: "By tasks", bill_by: "Tasks", hourly_rate: 50 }),
          project(203, { name: "By people", bill_by: "People", hourly_rate: 50 }),
          project(204, { name: "Not billed", bill_by: "none", is_billable: false, hourly_rate: null }),
        ]),
        "/task_assignments?per_page=2000": onePage("task_assignments", [
          { project: { id: 201 }, task: { id: 301 }, billable: true, hourly_rate: 110 },
          { project: { id: 202 }, task: { id: 301 }, billable: true, hourly_rate: 110 },
          { project: { id: 202 }, task: { id: 303 }, billable: true, hourly_rate: null },
          { project: { id: 203 }, task: { id: 301 }, billable: true, hourly_rate: 110 },
        ]),
        "/user_assignments?per_page=2000": onePage("user_assignments", [
          { project: { id: 203 }, user: { id: 7 }, use_default_rates: false, hourly_rate: 130 },
          { project: { id: 203 }, user: { id: 8 }, use_default_rates: true, hourly_rate: 999 },
        ]),
      }),
    );

    const { projects, billingSettingsHidden } = await fetchWith(harvest);

    expect(billingSettingsHidden).toBe(false);
    expect(projects).toEqual([
      { sourceId: "201", clientSourceId: "101", name: "By project", billing: "hourly", hourlyRate: { amount: 9550, currency: "EUR" }, tasks: [{ taskSourceId: "301", hourlyRate: null }] },
      {
        sourceId: "202",
        clientSourceId: "101",
        name: "By tasks",
        billing: "hourly",
        hourlyRate: null,
        tasks: [
          { taskSourceId: "301", hourlyRate: { amount: 11000, currency: "EUR" } },
          { taskSourceId: "303", hourlyRate: null },
        ],
      },
      {
        sourceId: "203",
        clientSourceId: "101",
        name: "By people",
        billing: "hourly",
        hourlyRate: null,
        hourlyRateByPerson: { "7": { amount: 13000, currency: "EUR" }, "8": { amount: 8000, currency: "EUR" } },
        tasks: [{ taskSourceId: "301", hourlyRate: null }],
      },
      { sourceId: "204", clientSourceId: "101", name: "Not billed", billing: "hourly", hourlyRate: null, tasks: [] },
    ]);
  });

  it("marks fixed fee projects and billable projects without a rate, but not a project that is not billable", async () => {
    const harvest = fakeHarvest(
      adminAccount({
        "/projects?per_page=2000": onePage("projects", [
          project(201, { is_fixed_fee: true, bill_by: "Project", hourly_rate: 95.5 }),
          project(202, { bill_by: "Project", hourly_rate: null }),
          project(203, { bill_by: "Tasks", hourly_rate: null }),
        ]),
        "/task_assignments?per_page=2000": onePage("task_assignments", [{ project: { id: 203 }, task: { id: 301 }, billable: true, hourly_rate: null }]),
      }),
    );

    const { projects } = await fetchWith(harvest);

    expect(projects.map(({ sourceId, billing }) => [sourceId, billing])).toEqual([
      ["201", "fixed_fee"],
      ["202", "without_rate"],
      ["203", "without_rate"],
    ]);
  });

  it("puts non-billable time on a non-billable task and splits a task billable on one project and not on another", async () => {
    const harvest = fakeHarvest(
      adminAccount({
        "/projects?per_page=2000": onePage("projects", [project(201, { name: "Website" }), project(202, { name: "Internal" })]),
        "/task_assignments?per_page=2000": onePage("task_assignments", [
          { project: { id: 201 }, task: { id: 301 }, billable: true, hourly_rate: null },
          { project: { id: 202 }, task: { id: 301 }, billable: false, hourly_rate: null },
          { project: { id: 201 }, task: { id: 302 }, billable: false, hourly_rate: null },
        ]),
        [allEntries]: onePage("time_entries", [
          timeEntry(401),
          timeEntry(402, { project: { id: 202 }, billable: false, billable_rate: null }),
          timeEntry(403, { task: { id: 302 }, billable: false, billable_rate: null }),
        ]),
      }),
    );

    const { tasks, projects, timeEntries } = await fetchWith(harvest);

    expect(tasks).toEqual([
      { sourceId: "301", name: "Design", billable: true },
      { sourceId: "301:non-billable", name: "Design (non-billable)", billable: false },
      { sourceId: "302:non-billable", name: "Admin", billable: false },
      { sourceId: "303:non-billable", name: "Unused", billable: false },
    ]);
    expect(projects.map(({ sourceId, tasks: ofProject }) => [sourceId, ofProject!.map(({ taskSourceId }) => taskSourceId)])).toEqual([
      ["201", ["301", "302:non-billable"]],
      ["202", ["301:non-billable"]],
    ]);
    expect(timeEntries.map(({ sourceId, taskSourceId, hourlyRate }) => [sourceId, taskSourceId, hourlyRate.amount])).toEqual([
      ["401", "301", 9550],
      ["402", "301:non-billable", 0],
      ["403", "302:non-billable", 0],
    ]);
  });

  it("gives no task rate to the non-billable side of a task on a project billed by tasks", async () => {
    const harvest = fakeHarvest(
      adminAccount({
        "/projects?per_page=2000": onePage("projects", [project(201, { bill_by: "Tasks", hourly_rate: null })]),
        "/task_assignments?per_page=2000": onePage("task_assignments", [
          { project: { id: 201 }, task: { id: 301 }, billable: true, hourly_rate: 110 },
          { project: { id: 201 }, task: { id: 302 }, billable: false, hourly_rate: 110 },
        ]),
      }),
    );

    const { projects } = await fetchWith(harvest);

    expect(projects[0]!.tasks).toEqual([
      { taskSourceId: "301", hourlyRate: { amount: 11000, currency: "EUR" } },
      { taskSourceId: "302:non-billable", hourlyRate: null },
    ]);
  });

  it("treats a task on a non-billable project as non-billable", async () => {
    const harvest = fakeHarvest(
      adminAccount({
        "/projects?per_page=2000": onePage("projects", [project(201, { is_billable: false, bill_by: "none", hourly_rate: null })]),
        "/task_assignments?per_page=2000": onePage("task_assignments", [{ project: { id: 201 }, task: { id: 301 }, billable: true, hourly_rate: null }]),
      }),
    );

    const { tasks, projects } = await fetchWith(harvest);

    expect(tasks).toContainEqual({ sourceId: "301:non-billable", name: "Design", billable: false });
    expect(projects[0]!.tasks).toEqual([{ taskSourceId: "301:non-billable", hourlyRate: null }]);
  });

  it("skips a running timer and says on which project and whose it was", async () => {
    const harvest = fakeHarvest(adminAccount({ [allEntries]: onePage("time_entries", [timeEntry(401, { is_running: true }), timeEntry(402)]) }));

    const { timeEntries, runningTimers } = await fetchWith(harvest);

    expect(timeEntries.map(({ sourceId }) => sourceId)).toEqual(["402"]);
    expect(runningTimers).toEqual([{ projectSourceId: "201", personSourceId: "7" }]);
  });
});

describe("harvestAccount with a token without admin rights", () => {
  it("fetches only its own user's projects, tasks and time through its project assignments", async () => {
    const harvest = fakeHarvest(
      memberAccount({
        [entriesOfUser7]: onePage("time_entries", [
          timeEntry(401),
          timeEntry(402, { project: { id: 202 }, client: { id: 102, currency: "JPY" }, billable: false, billable_rate: null }),
          timeEntry(403, { project: { id: 205, name: "Archived" }, client: { id: 105, name: "Old client", currency: "USD" }, task: { id: 309, name: "Support" } }),
        ]),
      }),
    );

    const data = await fetchWith(harvest);

    expect(harvest.requests.map(({ url }) => url.slice(base.length))).toEqual([
      "/users/me",
      "/users/me/project_assignments?per_page=2000",
      entriesOfUser7,
      invoicesPath,
    ]);
    expect(data.people).toEqual([{ sourceId: "7", name: "Robin Member" }]);
    expect(data.person).toBe("7");
    expect(data.clients).toEqual([
      { sourceId: "101", name: "Acme", currency: "EUR" },
      { sourceId: "102", name: "Nippon", currency: "JPY" },
      { sourceId: "105", name: "Old client", currency: "USD" },
    ]);
    expect(data.billingSettingsHidden).toBe(true);
    expect(data.projects).toEqual([
      {
        sourceId: "201",
        clientSourceId: "101",
        name: "Website",
        billing: "hourly",
        hourlyRate: { amount: 9000, currency: "EUR" },
        tasks: [
          { taskSourceId: "301", hourlyRate: { amount: 11000, currency: "EUR" } },
          { taskSourceId: "302:non-billable", hourlyRate: null },
        ],
      },
      { sourceId: "202", clientSourceId: "102", name: "App", billing: "hourly", hourlyRate: { amount: 12000, currency: "JPY" }, tasks: [{ taskSourceId: "301:non-billable", hourlyRate: null }] },
      { sourceId: "205", clientSourceId: "105", name: "Archived", billing: "without_rate", hourlyRate: null, tasks: [] },
    ]);
    expect(data.tasks).toEqual([
      { sourceId: "301", name: "Design", billable: true },
      { sourceId: "301:non-billable", name: "Design (non-billable)", billable: false },
      { sourceId: "302:non-billable", name: "Admin", billable: false },
      { sourceId: "309", name: "Support", billable: true },
    ]);
    expect(data.timeEntries.map(({ sourceId, projectSourceId, taskSourceId, hourlyRate }) => [sourceId, projectSourceId, taskSourceId, hourlyRate])).toEqual([
      ["401", "201", "301", { amount: 9550, currency: "EUR" }],
      ["402", "202", "301:non-billable", { amount: 0, currency: "JPY" }],
      ["403", "205", "309", { amount: 9550, currency: "USD" }],
    ]);
  });

  it("marks a project on which neither the user nor any task has a rate as one without a rate", async () => {
    const harvest = fakeHarvest(
      memberAccount({
        "/users/me/project_assignments?per_page=2000": onePage("project_assignments", [
          {
            project: { id: 201, name: "Website" },
            client: { id: 101, name: "Acme", currency: "EUR" },
            use_default_rates: false,
            hourly_rate: null,
            task_assignments: [{ task: { id: 301, name: "Design" }, billable: true, hourly_rate: null }],
          },
          {
            project: { id: 202, name: "App" },
            client: { id: 101, name: "Acme", currency: "EUR" },
            use_default_rates: false,
            hourly_rate: null,
            task_assignments: [{ task: { id: 301, name: "Design" }, billable: true, hourly_rate: 110 }],
          },
        ]),
      }),
    );

    const { projects } = await fetchWith(harvest);

    expect(projects.map(({ sourceId, billing, hourlyRate }) => [sourceId, billing, hourlyRate])).toEqual([
      ["201", "without_rate", null],
      ["202", "hourly", null],
    ]);
  });

  it("treats a token whose user has no access roles as one without admin rights", async () => {
    const harvest = fakeHarvest(memberAccount({ "/users/me": { id: 7, first_name: "Robin" } }));

    const data = await fetchWith(harvest);

    expect(data.people).toEqual([{ sourceId: "7", name: "Robin" }]);
  });
});

describe("harvestAccount fetching", () => {
  it("follows the next page links", async () => {
    const harvest = fakeHarvest(
      memberAccount({
        [entriesOfUser7]: { time_entries: [timeEntry(401)], links: { next: `${base}/time_entries?cursor=b&per_page=2000&user_id=7` } },
        "/time_entries?cursor=b&per_page=2000&user_id=7": onePage("time_entries", [timeEntry(402)]),
      }),
    );

    const { timeEntries } = await fetchWith(harvest);

    expect(timeEntries.map((entry) => entry.sourceId)).toEqual(["401", "402"]);
  });

  it("waits for Retry-After on a 429 and continues", async () => {
    let throttled = 2;
    const harvest = fakeHarvest(
      memberAccount({
        [entriesOfUser7]: () => {
          if (throttled-- > 0) return new Response("{}", { status: 429, headers: { "retry-after": "3" } });
          return Response.json(onePage("time_entries", [timeEntry(401)]));
        },
      }),
    );
    const waits: number[] = [];

    const { timeEntries } = await fetchWith(harvest, async (milliseconds) => {
      waits.push(milliseconds);
    });

    expect(waits).toEqual([3000, 3000]);
    expect(timeEntries.map((entry) => entry.sourceId)).toEqual(["401"]);
  });

  it.each([
    ["without a Retry-After", null, 15_000],
    ["with a Retry-After it cannot read", "soon", 15_000],
    ["with a Retry-After as a date", "Tue, 15 Dec 2026 21:00:20 GMT", 20_000],
  ])("waits on a 429 %s", async (_case, retryAfter, expected) => {
    let throttled = true;
    const harvest = fakeHarvest(
      memberAccount({
        [entriesOfUser7]: () => {
          if (!throttled) return Response.json(onePage("time_entries", []));
          throttled = false;
          return new Response("{}", { status: 429, headers: retryAfter === null ? {} : { "retry-after": retryAfter } });
        },
      }),
    );
    const waits: number[] = [];

    await harvestAccount(harvest.fetchImplementation, base, async (milliseconds) => {
      waits.push(milliseconds);
    }, () => new Date("2026-12-15T21:00:00Z"))(credentials);

    expect(waits).toEqual([expected]);
  });

  it("reports Harvest as unavailable when it keeps refusing with 429", async () => {
    const harvest = fakeHarvest(memberAccount({ [entriesOfUser7]: () => new Response("{}", { status: 429, headers: { "retry-after": "1" } }) }));

    await expect(fetchWith(harvest)).rejects.toBeInstanceOf(ImportSourceUnavailable);
  });

  it("never sends the token to a next page link on another host", async () => {
    const harvest = fakeHarvest(
      memberAccount({
        [entriesOfUser7]: { time_entries: [timeEntry(401)], links: { next: "https://elsewhere.example/v2/time_entries?page=2" } },
      }),
    );

    await expect(fetchWith(harvest)).rejects.toBeInstanceOf(ImportSourceUnavailable);
    expect(harvest.requests.map(({ url }) => url)).not.toContain("https://elsewhere.example/v2/time_entries?page=2");
  });

  it("skips time without a duration, time over 24 hours and time on a project it did not get", async () => {
    const harvest = fakeHarvest(
      adminAccount({
        [allEntries]: onePage("time_entries", [
          timeEntry(402, { hours: 0 }),
          timeEntry(403),
          timeEntry(404, { project: { id: 299 } }),
          timeEntry(405, { hours: 24 }),
          timeEntry(406, { hours: 24.01 }),
        ]),
      }),
    );

    const { timeEntries } = await fetchWith(harvest);

    expect(timeEntries.map((entry) => entry.sourceId)).toEqual(["403", "405"]);
  });

  it("reports Harvest as unavailable when it answers with something other than JSON", async () => {
    const notJson = (async () => new Response("<html>Maintenance</html>", { status: 200, headers: { "content-type": "text/html" } })) as unknown as typeof fetch;

    await expect(harvestAccount(notJson, base, noWait)(credentials)).rejects.toBeInstanceOf(ImportSourceUnavailable);
  });

  it.each([401, 403])("reports a token or account id that Harvest refuses with %i", async (status) => {
    await expect(fetchWith(fakeHarvest({}, status))).rejects.toBeInstanceOf(HarvestCredentialsRefused);
  });

  it("reports Harvest as unavailable when it fails or cannot be reached", async () => {
    await expect(fetchWith(fakeHarvest({}, 503))).rejects.toBeInstanceOf(ImportSourceUnavailable);
    const unreachable = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    await expect(harvestAccount(unreachable, base, noWait)(credentials)).rejects.toBeInstanceOf(ImportSourceUnavailable);
  });

  it("uses the official Harvest API unless it is given another address", async () => {
    const harvest = fakeHarvest({});

    await harvestAccount(harvest.fetchImplementation)(credentials).catch(() => undefined);

    expect(harvest.requests[0]!.url).toBe("https://api.harvestapp.com/v2/users/me");
  });
});

describe("harvestAccount and invoices", () => {
  it("brings the invoice of time invoiced in Harvest, also time marked as invoiced without one", async () => {
    const harvest = fakeHarvest(
      adminAccount({
        [allEntries]: onePage("time_entries", [
          timeEntry(401, { is_billed: true, invoice: { id: 9001, number: "1001" } }),
          timeEntry(402, { is_billed: true }),
          timeEntry(403),
        ]),
      }),
    );

    const { timeEntries } = await fetchWith(harvest);

    expect(timeEntries.map(({ sourceId, invoiced }) => ({ sourceId, invoiced }))).toEqual([
      { sourceId: "401", invoiced: { number: "1001" } },
      { sourceId: "402", invoiced: { number: null } },
      { sourceId: "403", invoiced: undefined },
    ]);
  });

  it("brings the numbers of the invoices Harvest issued, leaving out drafts", async () => {
    const harvest = fakeHarvest(
      adminAccount({
        [invoicesPath]: onePage("invoices", [
          { id: 9003, number: "INV-0043", state: "draft" },
          { id: 9002, number: "INV-0042", state: "open" },
          { id: 9001, number: "INV-0041", state: "paid" },
        ]),
      }),
    );

    const { invoiceNumbers } = await fetchWith(harvest);

    expect(invoiceNumbers).toEqual(["INV-0042", "INV-0041"]);
  });

  it("takes the invoice numbers from the time when the token may not read invoices", async () => {
    const harvest = fakeHarvest(
      memberAccount({
        [entriesOfUser7]: onePage("time_entries", [timeEntry(401, { is_billed: true, invoice: { id: 9001, number: "1001" } }), timeEntry(402)]),
      }),
    );

    const { invoiceNumbers } = await fetchWith(harvest);

    expect(invoiceNumbers).toEqual(["1001"]);
  });
});
