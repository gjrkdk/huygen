import { beforeEach, describe, expect, it } from "vitest";
import { expectInvalidInput, get, harvest, send, signUp } from "./api";
import { connect } from "./mcp-client";

const settings = { companyName: "Studio", country: "NL", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 };
const credentials = { token: "a-secret-harvest-token", accountId: "123456" };

const account = {
  clients: [{ sourceId: "101", name: "Acme", currency: "EUR" }],
  projects: [{ sourceId: "201", clientSourceId: "101", name: "Website", hourlyRate: { amount: 9500, currency: "EUR" } }],
  tasks: [{ sourceId: "301", name: "Design", billable: true }],
  timeEntries: [
    { sourceId: "401", projectSourceId: "201", taskSourceId: "301", date: "2026-11-02", minutes: 127, note: "Homepage", hourlyRate: { amount: 9500, currency: "EUR" } },
  ],
};

harvest.account = account;

beforeEach(() => {
  harvest.account = account;
});

async function signedUpWithCountry() {
  const { cookie } = await signUp();
  expect((await send("PUT", "/v1/workspace/settings", settings, cookie)).status).toBe(200);
  return cookie;
}

const counts = {
  clients: { new: 1, matched: 0, importedBefore: 0 },
  projects: { new: 1, matched: 0, importedBefore: 0 },
  tasks: { new: 1, matched: 0, importedBefore: 0 },
  timeEntries: { new: 1, importedBefore: 0 },
};

describe("/v1/imports", () => {
  it("stages a Harvest import, previews it and confirms it", async () => {
    const cookie = await signedUpWithCountry();

    const staged = await send("POST", "/v1/imports/harvest", credentials, cookie);

    expect(staged.status).toBe(201);
    const preview = (await staged.json()) as { id: string; stagedAt: string };
    expect(preview).toEqual({
      id: expect.any(String),
      source: "harvest",
      tool: "Harvest",
      stagedAt: expect.any(String),
      expiresAt: new Date(new Date(preview.stagedAt).getTime() + 24 * 60 * 60 * 1000).toISOString(),
      counts,
      clients: [{ name: "Acme", outcome: "new" }],
      projects: [{ name: "Website", clientName: "Acme", outcome: "new" }],
      tasks: [{ name: "Design", outcome: "new" }],
      people: [],
      person: null,
      billingSettingsHidden: false,
      dateOrder: null,
      projectRates: [],
      warnings: [],
      invoiceNumbering: null,
    });
    expect(JSON.stringify(preview)).not.toContain(credentials.token);
    expect(await (await get(`/v1/imports/${preview.id}`, { cookie })).json()).toEqual(preview);

    const confirmed = await send("POST", `/v1/imports/${preview.id}/confirm`, {}, cookie);

    expect(confirmed.status).toBe(200);
    expect(await confirmed.json()).toEqual({ id: preview.id, source: "harvest", counts });
    const { days } = (await (await get("/v1/time-entries", { cookie })).json()) as { days: { entries: unknown[] }[] };
    expect(days[0]!.entries[0]).toEqual(expect.objectContaining({ source: "import", sourceApp: "Harvest" }));
  });

  it("brings time invoiced in Harvest over locked and leaves it out of the unbilled time of the API and MCP", async () => {
    harvest.account = {
      ...account,
      timeEntries: [
        { ...account.timeEntries[0]!, invoiced: { number: "1001" } },
        { ...account.timeEntries[0]!, sourceId: "402", date: "2026-11-03", note: "Footer" },
      ],
    };
    const cookie = await signedUpWithCountry();
    const preview = (await (await send("POST", "/v1/imports/harvest", credentials, cookie)).json()) as { id: string };
    await send("POST", `/v1/imports/${preview.id}/confirm`, {}, cookie);

    const { days } = (await (await get("/v1/time-entries", { cookie })).json()) as {
      days: { entries: { id: string; note: string; onInvoice: boolean; invoicedElsewhere: unknown; project: { id: string } }[] }[];
    };
    const entries = days.flatMap((day) => day.entries);
    const invoiced = entries.find((entry) => entry.note === "Homepage")!;
    expect(entries.map(({ note, onInvoice, invoicedElsewhere }) => ({ note, onInvoice, invoicedElsewhere }))).toEqual([
      { note: "Footer", onInvoice: false, invoicedElsewhere: null },
      { note: "Homepage", onInvoice: true, invoicedElsewhere: { tool: "Harvest", number: "1001" } },
    ]);
    expect((await send("PUT", `/v1/time-entries/${invoiced.id}`, { projectId: invoiced.project.id, date: "2026-11-02", duration: "1:00" }, cookie)).status).toBe(409);
    expect((await send("DELETE", `/v1/time-entries/${invoiced.id}`, undefined, cookie)).status).toBe(409);
    expect((await send("POST", `/v1/time-entries/${invoiced.id}/resume`, { today: "2026-11-02" }, cookie)).status).toBe(409);
    const { client } = await connect(cookie);
    const unbilled = await client.callTool({ name: "list_unbilled_time", arguments: {} });
    expect((unbilled.structuredContent as { entries: { note: string }[] }).entries.map(({ note }) => note)).toEqual(["Footer"]);
  });

  it("suggests continuing after the highest Harvest invoice number and sets it when confirmed", async () => {
    harvest.account = { ...account, invoiceNumbers: ["INV-0041", "INV-0042"] };
    const cookie = await signedUpWithCountry();

    const preview = (await (await send("POST", "/v1/imports/harvest", credentials, cookie)).json()) as { id: string; invoiceNumbering: unknown };

    expect(preview.invoiceNumbering).toEqual({ highestNumber: "INV-0042", prefix: "INV-", nextNumber: 43 });
    const confirmed = await send("POST", `/v1/imports/${preview.id}/confirm`, { invoiceNumbering: { prefix: "INV-", nextNumber: 43 } }, cookie);
    expect(confirmed.status).toBe(200);
    expect(await (await get("/v1/workspace/invoice-numbering?today=2026-12-15", { cookie })).json()).toEqual({
      prefix: "INV-",
      nextNumber: 43,
      nextInvoiceNumber: "INV-0043",
    });
  });

  it("refuses a numbering that the invoice numbering settings refuse", async () => {
    harvest.account = { ...account, invoiceNumbers: ["INV-0042"] };
    const cookie = await signedUpWithCountry();
    const preview = (await (await send("POST", "/v1/imports/harvest", credentials, cookie)).json()) as { id: string };

    await expectInvalidInput(await send("POST", `/v1/imports/${preview.id}/confirm`, { invoiceNumbering: { prefix: "INV-1", nextNumber: 43 } }, cookie), {
      prefix: expect.stringMatching(/^Enter a prefix/),
    });
  });

  it("lists the confirmed imports and undoes one, so it can run again", async () => {
    const cookie = await signedUpWithCountry();
    const preview = (await (await send("POST", "/v1/imports/harvest", credentials, cookie)).json()) as { id: string };
    await send("POST", `/v1/imports/${preview.id}/confirm`, {}, cookie);

    const listed = await get("/v1/imports", { cookie });

    expect(listed.status).toBe(200);
    expect(await listed.json()).toEqual({ imports: [{ id: preview.id, source: "harvest", tool: "Harvest", confirmedAt: expect.any(String), counts }] });

    const undone = await send("POST", `/v1/imports/${preview.id}/undo`, {}, cookie);

    expect(undone.status).toBe(200);
    expect(await undone.json()).toEqual({ id: preview.id, source: "harvest", tool: "Harvest", removed: { clients: 1, projects: 1, tasks: 1, timeEntries: 1 } });
    expect(await (await get("/v1/imports", { cookie })).json()).toEqual({ imports: [] });
    const undoneTwice = await send("POST", `/v1/imports/${preview.id}/undo`, {}, cookie);
    expect(undoneTwice.status).toBe(404);
    expect(await undoneTwice.json()).toEqual({ error: "This import was undone already or does not exist." });
    const again = (await (await send("POST", "/v1/imports/harvest", credentials, cookie)).json()) as { counts: unknown };
    expect(again.counts).toEqual(counts);
  });

  it("refuses to undo an import whose time is on an invoice, and says why", async () => {
    const cookie = await signedUpWithCountry();
    const preview = (await (await send("POST", "/v1/imports/harvest", credentials, cookie)).json()) as { id: string };
    await send("POST", `/v1/imports/${preview.id}/confirm`, {}, cookie);
    const { clients } = (await (await get("/v1/clients", { cookie })).json()) as { clients: { id: string }[] };
    expect((await send("POST", "/v1/invoices", { clientId: clients[0]!.id, from: "2026-11-01", to: "2026-11-30" }, cookie)).status).toBe(201);

    const refused = await send("POST", `/v1/imports/${preview.id}/undo`, {}, cookie);

    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: "Time from this import is on an invoice, so the import cannot be undone. Take that time off the draft, or credit the invoice, first.",
    });
  });

  it("answers 404 for an import that was confirmed already or does not exist", async () => {
    const cookie = await signedUpWithCountry();
    const preview = (await (await send("POST", "/v1/imports/harvest", credentials, cookie)).json()) as { id: string };
    await send("POST", `/v1/imports/${preview.id}/confirm`, {}, cookie);

    expect((await send("POST", `/v1/imports/${preview.id}/confirm`, {}, cookie)).status).toBe(404);
    expect((await get(`/v1/imports/${preview.id}`, { cookie })).status).toBe(404);
  });

  it("lets the user pick themself from the people of an admin token, with the warnings for that person", async () => {
    const cookie = await signedUpWithCountry();
    const account = harvest.account;
    harvest.account = {
      ...account,
      people: [
        { sourceId: "7", name: "Robin" },
        { sourceId: "8", name: "Sam" },
      ],
      person: "7",
      timeEntries: account.timeEntries.map((entry) => ({ ...entry, personSourceId: "7" })),
      runningTimers: [{ projectSourceId: "201", personSourceId: "8" }],
    };
    const preview = (await (await send("POST", "/v1/imports/harvest", credentials, cookie)).json()) as { id: string };
    harvest.account = account;

    const chosen = await send("PATCH", `/v1/imports/${preview.id}`, { person: "8" }, cookie);

    expect(chosen.status).toBe(200);
    expect(await chosen.json()).toEqual(
      expect.objectContaining({
        person: "8",
        people: [
          { sourceId: "7", name: "Robin" },
          { sourceId: "8", name: "Sam" },
        ],
        counts: expect.objectContaining({ timeEntries: { new: 0, importedBefore: 0 } }),
        warnings: [{ kind: "running_timer", projectName: "Website", clientName: "Acme" }],
      }),
    );
    await expectInvalidInput(await send("PATCH", `/v1/imports/${preview.id}`, { person: "9" }, cookie), {
      person: "Choose a person from the account.",
    });
  });

  it("refuses without a token or an account id", async () => {
    const cookie = await signedUpWithCountry();

    await expectInvalidInput(await send("POST", "/v1/imports/harvest", { token: "", accountId: "" }, cookie), {
      token: "Enter a Harvest personal access token.",
      accountId: "Enter your Harvest account id.",
    });
  });

  it("answers 409 while the workspace has no country", async () => {
    const { cookie } = await signUp();

    const refused = await send("POST", "/v1/imports/harvest", credentials, cookie);

    expect(refused.status).toBe(409);
  });

  it("needs a session", async () => {
    expect((await send("POST", "/v1/imports/harvest", credentials)).status).toBe(401);
  });
});

describe("/v1/imports/csv", () => {
  const file = ["Date,Who,Client,Project,Hours,Note", "03/04/2026,Robin,Acme,Website,1:30,Homepage", "05/04/2026,Sam,Acme,Website,2,Logo"].join("\n");
  const mapping = { date: "Date", person: "Who", client: "Client", project: "Project", duration: "Hours", note: "Note" };

  it("reads the columns of a file", async () => {
    const cookie = await signedUpWithCountry();

    const response = await send("POST", "/v1/imports/csv/columns", { file }, cookie);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ columns: ["Date", "Who", "Client", "Project", "Hours", "Note"], recognised: null });
    await expectInvalidInput(await send("POST", "/v1/imports/csv/columns", { file: "" }, cookie), {
      file: "The file is empty. Upload a CSV export with a header row.",
    });
  });

  it("recognises the export of a known tool and fills in its mapping", async () => {
    const cookie = await signedUpWithCountry();
    const toggl = ["User,Email,Client,Project,Task,Description,Billable,Start date,Start time,End date,End time,Duration,Tags,Amount (EUR)", "Anna,a@example.com,Acme,Website,,Homepage,Yes,2026-11-02,09:00:00,2026-11-02,10:30:00,01:30:00,,142.50"].join("\n");

    const response = await send("POST", "/v1/imports/csv/columns", { file: toggl }, cookie);

    expect(await response.json()).toMatchObject({
      recognised: { tool: "Toggl", mapping: { date: "Start date", person: "User", duration: "Duration", billable: "Billable" } },
    });
  });

  it("stages a file with its mapping, takes the choices of the preview and confirms it", async () => {
    const cookie = await signedUpWithCountry();

    const staged = await send("POST", "/v1/imports/csv", { file, tool: "Toggl", mapping }, cookie);

    expect(staged.status).toBe(201);
    const preview = (await staged.json()) as { id: string; projectRates: { project: string }[] };
    expect(preview).toMatchObject({
      source: "csv",
      tool: "Toggl",
      people: [
        { sourceId: "Robin", name: "Robin" },
        { sourceId: "Sam", name: "Sam" },
      ],
      person: null,
      dateOrder: { choices: ["day_month_year", "month_day_year"], chosen: null },
      projectRates: [{ project: expect.any(String), projectName: "Website", clientName: "Acme", currency: "EUR", hourlyRate: null }],
      warnings: [{ kind: "without_rate", projectName: "Website", clientName: "Acme" }],
    });
    await expectInvalidInput(await send("POST", `/v1/imports/${preview.id}/confirm`, {}, cookie), {
      dateOrder: "Choose how the file writes its dates.",
      person: "Choose which person in the file you are.",
    });

    const changed = await send(
      "PATCH",
      `/v1/imports/${preview.id}`,
      { person: "Robin", dateOrder: "day_month_year", projectRates: [{ project: preview.projectRates[0]!.project, hourlyRate: { amount: 9000, currency: "EUR" } }] },
      cookie,
    );

    expect(changed.status).toBe(200);
    expect(await changed.json()).toMatchObject({
      person: "Robin",
      dateOrder: { chosen: "day_month_year" },
      projectRates: [{ hourlyRate: { amount: 9000, currency: "EUR" } }],
      warnings: [],
      counts: { timeEntries: { new: 1, importedBefore: 0 } },
    });
    const confirmed = await send("POST", `/v1/imports/${preview.id}/confirm`, {}, cookie);
    expect(confirmed.status).toBe(200);
    const { days } = (await (await get("/v1/time-entries", { cookie })).json()) as {
      days: { entries: { date: string; durationMinutes: number; hourlyRate: unknown; sourceApp: string }[] }[];
    };
    expect(days.flatMap((day) => day.entries).map(({ date, durationMinutes, hourlyRate, sourceApp }) => ({ date, durationMinutes, hourlyRate, sourceApp }))).toEqual([
      { date: "2026-04-03", durationMinutes: 90, hourlyRate: { amount: 9000, currency: "EUR" }, sourceApp: "Toggl" },
    ]);
  });

  it("refuses a mapping that misses a field or names a column the file does not have", async () => {
    const cookie = await signedUpWithCountry();

    await expectInvalidInput(await send("POST", "/v1/imports/csv", { file, tool: "Toggl", mapping: { date: "Day", project: "Project" } }, cookie), {
      date: 'The file has no column "Day".',
      duration: "Choose the column with the duration, or the columns with the start and the end.",
    });
  });
});
