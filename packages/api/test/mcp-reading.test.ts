import { describe, expect, it } from "vitest";
import { api, post, send, signUp } from "./api";
import { formatDate } from "../src/format";
import { connect } from "./mcp-client";

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

async function created<T>(response: Response) {
  expect(response.status).toBe(201);
  return (await response.json()) as T;
}

async function clientOf(cookie: string, name = "Acme") {
  return created<{ id: string }>(await post("/v1/clients", { ...acme, name }, cookie));
}

async function projectOf(cookie: string, clientId: string, name = "Website", amount = 10000) {
  return created<{ id: string }>(
    await post("/v1/projects", { clientId, name, hourlyRate: { amount, currency: "EUR" }, startsOn: "2026-01-01" }, cookie),
  );
}

async function restGet(path: string, cookie: string) {
  return (await api.request(path, { headers: { cookie } })).json();
}

describe("list_projects", () => {
  it("returns the workspace's projects as the REST API gives them, with a short text", async () => {
    const { cookie } = await signUp();
    const { id: clientId } = await clientOf(cookie);
    await projectOf(cookie, clientId, "Website", 9550);
    await projectOf(cookie, clientId, "App", 12000);
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "list_projects", arguments: {} });

    expect(result.structuredContent).toEqual(await restGet("/v1/projects", cookie));
    expect(result.content).toEqual([
      { type: "text", text: "The workspace has 2 projects: App for Acme at €120.00 an hour, Website for Acme at €95.50 an hour." },
    ]);
  });

  it("never returns the projects of another workspace", async () => {
    const other = await signUp();
    await projectOf(other.cookie, (await clientOf(other.cookie)).id);
    const { cookie } = await signUp();
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "list_projects", arguments: {} });

    expect(result.structuredContent).toEqual({ projects: [] });
    expect(result.content).toEqual([{ type: "text", text: "The workspace has no projects yet." }]);
  });
});

const studio = {
  companyName: "Studio Huygens",
  street: "Herengracht 1",
  postalCode: "1015 BA",
  city: "Amsterdam",
  country: "NL",
  defaultVatRate: "21",
  taxName: "VAT",
  paymentTermDays: 30,
};

async function invoicingWorkspace() {
  const { cookie } = await signUp();
  expect((await send("PUT", "/v1/workspace/settings", studio, cookie)).status).toBe(200);
  const { id: clientId } = await clientOf(cookie);
  const { id: projectId } = await projectOf(cookie, clientId);
  return { cookie, clientId, projectId };
}

type Workspace = Awaited<ReturnType<typeof invoicingWorkspace>>;

async function draftOn({ cookie, clientId, projectId }: Workspace, date: string) {
  await created(await post("/v1/time-entries", { projectId, date, duration: "2:00" }, cookie));
  const { id } = await created<{ id: string }>(await post("/v1/invoices?today=2026-11-01", { clientId, from: date, to: date }, cookie));
  return id;
}

async function sentWithDueDate(workspace: Workspace, date: string, dueDate: string) {
  const id = await draftOn(workspace, date);
  const dates = { invoiceDate: date, dueDate };
  expect((await send("PATCH", `/v1/invoices/${id}?today=2026-11-01`, dates, workspace.cookie)).status).toBe(200);
  expect((await post(`/v1/invoices/${id}/finalise?today=2026-11-01`, {}, workspace.cookie)).status).toBe(200);
  expect((await post(`/v1/invoices/${id}/sends?today=2026-11-02`, {}, workspace.cookie)).status).toBe(201);
  return id;
}

describe("list_invoices", () => {
  it("returns the workspace's invoices as the REST API gives them on the given day, with a short text", async () => {
    const workspace = await invoicingWorkspace();
    await draftOn(workspace, "2026-11-20");
    await sentWithDueDate(workspace, "2026-11-02", "2026-11-30");
    const { client } = await connect(workspace.cookie);

    const result = await client.callTool({ name: "list_invoices", arguments: { today: "2026-12-01" } });

    expect(result.structuredContent).toEqual(await restGet("/v1/invoices?today=2026-12-01", workspace.cookie));
    expect(result.content).toEqual([
      {
        type: "text",
        text: "2 invoices:\n2026-0001 for Acme, €242.00, overdue\nDraft for Acme, €242.00, draft",
      },
    ]);
  });

  it("keeps only the overdue ones, as the app does", async () => {
    const workspace = await invoicingWorkspace();
    await draftOn(workspace, "2026-11-20");
    const overdue = await sentWithDueDate(workspace, "2026-11-02", "2026-11-30");
    await sentWithDueDate(workspace, "2026-11-03", "2026-12-15");
    const { client } = await connect(workspace.cookie);

    const result = await client.callTool({ name: "list_invoices", arguments: { filter: "overdue", today: "2026-12-01" } });

    expect(result.structuredContent).toEqual(await restGet("/v1/invoices?progress=overdue&today=2026-12-01", workspace.cookie));
    expect(result.structuredContent).toMatchObject({ invoices: [{ id: overdue }] });
  });

  it("keeps only the open ones, as the app does", async () => {
    const workspace = await invoicingWorkspace();
    await draftOn(workspace, "2026-11-20");
    await sentWithDueDate(workspace, "2026-11-02", "2026-11-30");
    await sentWithDueDate(workspace, "2026-11-03", "2026-12-15");
    const { client } = await connect(workspace.cookie);

    const result = await client.callTool({ name: "list_invoices", arguments: { filter: "open", today: "2026-12-01" } });

    expect(result.structuredContent).toEqual(await restGet("/v1/invoices?progress=open&today=2026-12-01", workspace.cookie));
    expect((result.structuredContent as { invoices: unknown[] }).invoices).toHaveLength(2);
  });

  it("shows an invoice as sent on its due date and as overdue from the day after", async () => {
    const workspace = await invoicingWorkspace();
    await sentWithDueDate(workspace, "2026-11-02", "2026-11-30");
    const { client } = await connect(workspace.cookie);

    const onDueDate = await client.callTool({ name: "list_invoices", arguments: { today: "2026-11-30" } });
    const dayAfter = await client.callTool({ name: "list_invoices", arguments: { today: "2026-12-01" } });

    expect(onDueDate.structuredContent).toMatchObject({ invoices: [{ progress: "sent" }] });
    expect(dayAfter.structuredContent).toMatchObject({ invoices: [{ progress: "overdue" }] });
  });

  it("never returns the invoices of another workspace", async () => {
    await draftOn(await invoicingWorkspace(), "2026-11-20");
    const { cookie } = await signUp();
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "list_invoices", arguments: {} });

    expect(result.structuredContent).toEqual({ invoices: [] });
    expect(result.content).toEqual([{ type: "text", text: "There are no invoices." }]);
  });

  it("refuses a day that is not a date with the use case's message", async () => {
    const { cookie } = await signUp();
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "list_invoices", arguments: { today: "tomorrow" } });

    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: "text", text: "Give today's date, such as 2026-12-10." }]);
  });
});

describe("get_invoice", () => {
  it("returns the invoice as the REST API gives it on the given day, with a short text", async () => {
    const workspace = await invoicingWorkspace();
    const id = await sentWithDueDate(workspace, "2026-11-02", "2026-11-30");
    const { client } = await connect(workspace.cookie);

    const result = await client.callTool({ name: "get_invoice", arguments: { invoiceId: id, today: "2026-12-01" } });

    const rest = (await restGet(`/v1/invoices/${id}?today=2026-12-01`, workspace.cookie)) as { sends: { occurredAt: string }[] };
    expect(result.structuredContent).toEqual(rest);
    expect(result.content).toEqual([
      {
        type: "text",
        text: [
          "Invoice 2026-0001 for Acme, 2 Nov 2026 to 2 Nov 2026: overdue.",
          "Invoice date 2 Nov 2026, due 30 Nov 2026.",
          "1 line, subtotal €200.00, VAT €42.00, total €242.00.",
          `Marked as sent on ${formatDate(new Date(rest.sends[0]!.occurredAt))} at ${rest.sends[0]!.occurredAt.slice(11, 16)} UTC.`,
        ].join("\n"),
      },
    ]);
  });

  it("shows the invoice as sent on its due date and as overdue from the day after", async () => {
    const workspace = await invoicingWorkspace();
    const id = await sentWithDueDate(workspace, "2026-11-02", "2026-11-30");
    const { client } = await connect(workspace.cookie);

    const onDueDate = await client.callTool({ name: "get_invoice", arguments: { invoiceId: id, today: "2026-11-30" } });
    const dayAfter = await client.callTool({ name: "get_invoice", arguments: { invoiceId: id, today: "2026-12-01" } });

    expect(onDueDate.structuredContent).toMatchObject({ progress: "sent" });
    expect(dayAfter.structuredContent).toMatchObject({ progress: "overdue" });
  });

  it("shows a paid invoice with its payment date", async () => {
    const workspace = await invoicingWorkspace();
    const id = await sentWithDueDate(workspace, "2026-11-02", "2026-11-30");
    expect((await send("PUT", `/v1/invoices/${id}/payment`, { paidOn: "2026-12-04" }, workspace.cookie)).status).toBe(200);
    const { client } = await connect(workspace.cookie);

    const result = await client.callTool({ name: "get_invoice", arguments: { invoiceId: id, today: "2026-12-10" } });

    expect(result.structuredContent).toMatchObject({ progress: "paid", paidOn: "2026-12-04" });
    expect((result.content as { text: string }[])[0]!.text).toContain(": paid on 4 Dec 2026.");
  });

  it("does not show an invoice of another workspace", async () => {
    const id = await draftOn(await invoicingWorkspace(), "2026-11-20");
    const { cookie } = await signUp();
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "get_invoice", arguments: { invoiceId: id } });

    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: "text", text: "There is no such invoice." }]);
  });
});

async function timeOn(cookie: string, projectId: string, date: string, duration: string, taskId?: string) {
  return created<{ id: string }>(await post("/v1/time-entries", { projectId, date, duration, taskId }, cookie));
}

async function taskOn(cookie: string, projectId: string, name: string, billable: boolean) {
  const task = await created<{ id: string }>(await post("/v1/tasks", { name, billable }, cookie));
  expect((await send("PUT", `/v1/projects/${projectId}/tasks`, { taskIds: [task.id] }, cookie)).status).toBe(200);
  return task;
}

async function resumedTimer(cookie: string, projectId: string) {
  const entry = await timeOn(cookie, projectId, "2026-12-04", "1:00");
  expect((await send("POST", `/v1/time-entries/${entry.id}/resume`, { today: "2026-12-04" }, cookie)).status).toBe(200);
}

async function trackedWorkspace() {
  const { cookie } = await signUp();
  const acmeClient = await clientOf(cookie, "Acme");
  const globex = await clientOf(cookie, "Globex");
  const website = await projectOf(cookie, acmeClient.id, "Website", 10000);
  const app = await projectOf(cookie, acmeClient.id, "App", 12000);
  const shop = await projectOf(cookie, globex.id, "Shop", 8000);
  const internal = await taskOn(cookie, website.id, "Internal", false);
  return { cookie, acme: acmeClient, globex, website, app, shop, internal };
}

describe("get_time_summary", () => {
  it("sums the hours and the billable amount per client and per project over the period", async () => {
    const { cookie, acme: acmeClient, globex, website, app, shop, internal } = await trackedWorkspace();
    await timeOn(cookie, website.id, "2026-12-01", "2:00");
    await timeOn(cookie, website.id, "2026-12-02", "1:00", internal.id);
    await timeOn(cookie, app.id, "2026-12-31", "0:30");
    await timeOn(cookie, shop.id, "2026-12-15", "1:15");
    await timeOn(cookie, shop.id, "2027-01-01", "5:00");
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "get_time_summary", arguments: { from: "2026-12-01", to: "2026-12-31" } });

    expect(result.structuredContent).toEqual({
      period: { from: "2026-12-01", to: "2026-12-31" },
      minutes: 285,
      billableMinutes: 225,
      amounts: [{ amount: 36000, currency: "EUR" }],
      clients: [
        {
          client: { id: acmeClient.id, name: "Acme" },
          minutes: 210,
          billableMinutes: 150,
          amounts: [{ amount: 26000, currency: "EUR" }],
          projects: [
            {
              project: { id: app.id, name: "App" },
              minutes: 30,
              billableMinutes: 30,
              amounts: [{ amount: 6000, currency: "EUR" }],
            },
            {
              project: { id: website.id, name: "Website" },
              minutes: 180,
              billableMinutes: 120,
              amounts: [{ amount: 20000, currency: "EUR" }],
            },
          ],
        },
        {
          client: { id: globex.id, name: "Globex" },
          minutes: 75,
          billableMinutes: 75,
          amounts: [{ amount: 10000, currency: "EUR" }],
          projects: [
            {
              project: { id: shop.id, name: "Shop" },
              minutes: 75,
              billableMinutes: 75,
              amounts: [{ amount: 10000, currency: "EUR" }],
            },
          ],
        },
      ],
    });
    expect(result.content).toEqual([
      {
        type: "text",
        text: [
          "4:45 h from 1 Dec 2026 to 31 Dec 2026, of which 3:45 h billable for €360.00.",
          "Acme: 3:30 h, 2:30 h billable for €260.00",
          "  App: 0:30 h, 0:30 h billable for €60.00",
          "  Website: 3:00 h, 2:00 h billable for €200.00",
          "Globex: 1:15 h, 1:15 h billable for €100.00",
          "  Shop: 1:15 h, 1:15 h billable for €100.00",
        ].join("\n"),
      },
    ]);
  });

  it("keeps only one client or one project", async () => {
    const { cookie, globex, website, app, shop } = await trackedWorkspace();
    await timeOn(cookie, website.id, "2026-12-01", "2:00");
    await timeOn(cookie, app.id, "2026-12-01", "1:00");
    await timeOn(cookie, shop.id, "2026-12-01", "1:00");
    const { client } = await connect(cookie);
    const period = { from: "2026-12-01", to: "2026-12-31" };

    const forGlobex = await client.callTool({ name: "get_time_summary", arguments: { ...period, clientId: globex.id } });
    const forApp = await client.callTool({ name: "get_time_summary", arguments: { ...period, projectId: app.id } });

    expect(forGlobex.structuredContent).toMatchObject({ minutes: 60, clients: [{ client: { name: "Globex" } }] });
    expect(forApp.structuredContent).toMatchObject({
      minutes: 60,
      clients: [{ client: { name: "Acme" }, projects: [{ project: { name: "App" } }] }],
    });
  });

  it("counts time that is already on an invoice", async () => {
    const { cookie, acme: acmeClient, website } = await trackedWorkspace();
    await timeOn(cookie, website.id, "2026-12-01", "2:00");
    await created(await post("/v1/invoices", { clientId: acmeClient.id, from: "2026-12-01", to: "2026-12-31" }, cookie));
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "get_time_summary", arguments: { from: "2026-12-01", to: "2026-12-31" } });

    expect(result.structuredContent).toMatchObject({ minutes: 120, amounts: [{ amount: 20000, currency: "EUR" }] });
  });

  it("never counts the time of another workspace", async () => {
    const other = await trackedWorkspace();
    await timeOn(other.cookie, other.website.id, "2026-12-01", "2:00");
    const { cookie } = await signUp();
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "get_time_summary", arguments: { from: "2026-12-01", to: "2026-12-31" } });

    expect(result.structuredContent).toEqual({
      period: { from: "2026-12-01", to: "2026-12-31" },
      minutes: 0,
      billableMinutes: 0,
      amounts: [],
      clients: [],
    });
    expect(result.content).toEqual([{ type: "text", text: "No time from 1 Dec 2026 to 31 Dec 2026." }]);
  });

  it("counts a running timer with the minutes it had before its current run", async () => {
    const { cookie, website } = await trackedWorkspace();
    await resumedTimer(cookie, website.id);
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "get_time_summary", arguments: { from: "2026-12-01", to: "2026-12-31" } });

    expect(result.structuredContent).toMatchObject({ minutes: 60, billableMinutes: 60, amounts: [{ amount: 10000, currency: "EUR" }] });
  });

  it("keeps the amounts per currency and never adds them up", async () => {
    const { cookie, website } = await trackedWorkspace();
    const { id: dollarClient } = await created<{ id: string }>(
      await post("/v1/clients", { ...acme, name: "Initech", currency: "USD" }, cookie),
    );
    const { id: dollarProject } = await created<{ id: string }>(
      await post(
        "/v1/projects",
        { clientId: dollarClient, name: "Portal", hourlyRate: { amount: 15000, currency: "USD" }, startsOn: "2026-01-01" },
        cookie,
      ),
    );
    await timeOn(cookie, website.id, "2026-12-01", "1:00");
    await timeOn(cookie, dollarProject, "2026-12-01", "2:00");
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "get_time_summary", arguments: { from: "2026-12-01", to: "2026-12-31" } });

    expect(result.structuredContent).toMatchObject({
      minutes: 180,
      amounts: [
        { amount: 10000, currency: "EUR" },
        { amount: 30000, currency: "USD" },
      ],
    });
    expect((result.content as { text: string }[])[0]!.text.split("\n")[0]).toBe(
      "3:00 h from 1 Dec 2026 to 31 Dec 2026, of which 3:00 h billable for €100.00 and US$300.00.",
    );
  });

  it("adds up the minutes at one rate before it rounds the amount", async () => {
    const { cookie, acme: acmeClient } = await trackedWorkspace();
    const { id: cheap } = await projectOf(cookie, acmeClient.id, "Support", 100);
    await timeOn(cookie, cheap, "2026-12-01", "0:10");
    await timeOn(cookie, cheap, "2026-12-02", "0:10");
    await timeOn(cookie, cheap, "2026-12-03", "0:10");
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "get_time_summary", arguments: { from: "2026-12-01", to: "2026-12-31" } });

    expect(result.structuredContent).toMatchObject({ minutes: 30, amounts: [{ amount: 50, currency: "EUR" }] });
  });

  it("refuses a client or project that is not an id, with every message", async () => {
    const { cookie } = await signUp();
    const { client } = await connect(cookie);

    const result = await client.callTool({
      name: "get_time_summary",
      arguments: { from: "2026-12-01", to: "2026-12-31", clientId: "Acme", projectId: "Website" },
    });

    expect(result).toMatchObject({ isError: true, content: [{ type: "text", text: "Choose a client. Choose a project." }] });
  });

  it("refuses a period that ends before it starts", async () => {
    const { cookie } = await signUp();
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "get_time_summary", arguments: { from: "2026-12-31", to: "2026-12-01" } });

    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: "text", text: "The last day of the period cannot be before the first." }]);
  });
});

describe("list_unbilled_time", () => {
  it("lists the billable time entries that are not on an invoice yet, with a short text", async () => {
    const { cookie, acme: acmeClient, globex, website, shop, internal } = await trackedWorkspace();
    await timeOn(cookie, website.id, "2026-11-30", "1:00");
    await created(await post("/v1/invoices", { clientId: acmeClient.id, from: "2026-11-01", to: "2026-11-30" }, cookie));
    const onWebsite = await timeOn(cookie, website.id, "2026-12-02", "1:30");
    await timeOn(cookie, website.id, "2026-12-03", "1:00", internal.id);
    const onShop = await timeOn(cookie, shop.id, "2026-12-01", "0:45");
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "list_unbilled_time", arguments: {} });

    expect(result.structuredContent).toEqual({
      minutes: 135,
      invoicedMinutes: 135,
      amounts: [{ amount: 21000, currency: "EUR" }],
      entries: [
        {
          id: onShop.id,
          date: "2026-12-01",
          durationMinutes: 45,
          invoicedMinutes: 45,
          note: null,
          client: { id: globex.id, name: "Globex" },
          project: { id: shop.id, name: "Shop" },
          task: null,
          hourlyRate: { amount: 8000, currency: "EUR" },
        },
        {
          id: onWebsite.id,
          date: "2026-12-02",
          durationMinutes: 90,
          invoicedMinutes: 90,
          note: null,
          client: { id: acmeClient.id, name: "Acme" },
          project: { id: website.id, name: "Website" },
          task: null,
          hourlyRate: { amount: 10000, currency: "EUR" },
        },
      ],
    });
    expect(result.content).toEqual([
      {
        type: "text",
        text: [
          "2 unbilled time entries, 2:15 h for €210.00:",
          "1 Dec 2026, Globex, Shop: 0:45 h",
          "2 Dec 2026, Acme, Website: 1:30 h",
        ].join("\n"),
      },
    ]);
  });

  it("rounds the entries and bills them as a draft invoice of the same time would", async () => {
    const { cookie, acme: acmeClient, website, app } = await trackedWorkspace();
    const rounding = { stepMinutes: 15, direction: "up" };
    expect((await send("PUT", "/v1/workspace/invoice-rounding", rounding, cookie)).status).toBe(200);
    const fifty = await timeOn(cookie, website.id, "2026-12-01", "0:50");
    const seven = await timeOn(cookie, website.id, "2026-12-02", "0:07");
    await timeOn(cookie, app.id, "2026-12-03", "0:20");
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "list_unbilled_time", arguments: { clientId: acmeClient.id } });
    const draft = await created<{ totals: { subtotal: unknown } }>(
      await post("/v1/invoices", { clientId: acmeClient.id, from: "2026-12-01", to: "2026-12-31" }, cookie),
    );

    expect(result.structuredContent).toMatchObject({
      minutes: 77,
      invoicedMinutes: 105,
      amounts: [{ amount: 18500, currency: "EUR" }],
      entries: [
        { id: fifty.id, durationMinutes: 50, invoicedMinutes: 60 },
        { id: seven.id, durationMinutes: 7, invoicedMinutes: 15 },
        { durationMinutes: 20, invoicedMinutes: 30 },
      ],
    });
    expect((result.structuredContent as { amounts: unknown[] }).amounts).toEqual([draft.totals.subtotal]);
    expect((result.content as { text: string }[])[0]!.text).toBe(
      [
        "3 unbilled time entries, 1:17 h, invoiced as 1:45 h for €185.00:",
        "1 Dec 2026, Acme, Website: 0:50 h, invoiced as 1:00 h",
        "2 Dec 2026, Acme, Website: 0:07 h, invoiced as 0:15 h",
        "3 Dec 2026, Acme, App: 0:20 h, invoiced as 0:30 h",
      ].join("\n"),
    );
  });

  it("leaves out a running timer", async () => {
    const { cookie, website } = await trackedWorkspace();
    await resumedTimer(cookie, website.id);
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "list_unbilled_time", arguments: {} });

    expect(result.structuredContent).toEqual({ minutes: 0, invoicedMinutes: 0, amounts: [], entries: [] });
  });

  it("refuses a client that is not an id and a period that is not one", async () => {
    const { cookie } = await signUp();
    const { client } = await connect(cookie);

    const notAnId = await client.callTool({ name: "list_unbilled_time", arguments: { clientId: "Acme" } });
    const reversed = await client.callTool({ name: "list_unbilled_time", arguments: { from: "2026-12-31", to: "2026-12-01" } });
    const notADate = await client.callTool({ name: "list_unbilled_time", arguments: { from: "December" } });

    expect(notAnId).toMatchObject({ isError: true, content: [{ type: "text", text: "Choose a client." }] });
    expect(reversed).toMatchObject({
      isError: true,
      content: [{ type: "text", text: "The last day of the period cannot be before the first." }],
    });
    expect(notADate).toMatchObject({
      isError: true,
      content: [{ type: "text", text: "Enter the first day of the period, such as 2026-11-01." }],
    });
  });

  it("keeps only one client and the period", async () => {
    const { cookie, acme: acmeClient, website, app, shop } = await trackedWorkspace();
    await timeOn(cookie, website.id, "2026-11-30", "1:00");
    const inDecember = await timeOn(cookie, app.id, "2026-12-01", "1:00");
    await timeOn(cookie, shop.id, "2026-12-01", "1:00");
    const { client } = await connect(cookie);

    const result = await client.callTool({
      name: "list_unbilled_time",
      arguments: { clientId: acmeClient.id, from: "2026-12-01", to: "2026-12-31" },
    });

    expect(result.structuredContent).toMatchObject({ minutes: 60, entries: [{ id: inDecember.id }] });
    expect((result.structuredContent as { entries: unknown[] }).entries).toHaveLength(1);
  });

  it("never lists the time of another workspace", async () => {
    const other = await trackedWorkspace();
    await timeOn(other.cookie, other.website.id, "2026-12-01", "2:00");
    const { cookie } = await signUp();
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "list_unbilled_time", arguments: {} });

    expect(result.structuredContent).toEqual({ minutes: 0, invoicedMinutes: 0, amounts: [], entries: [] });
    expect(result.content).toEqual([{ type: "text", text: "There is no unbilled time." }]);
  });
});
