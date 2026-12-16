import { createDatabase } from "@huygen/domain";
import { extractText, getDocumentProxy } from "unpdf";
import { afterAll, describe, expect, inject, it } from "vitest";
import { api, post, send, signUp } from "./api";
import { connect } from "./mcp-client";

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

async function projectFor(cookie: string) {
  const client = (await (await post("/v1/clients", acme, cookie)).json()) as { id: string };
  const project = await post("/v1/projects", { clientId: client.id, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" } }, cookie);
  return (await project.json()) as { id: string; name: string; client: { id: string; name: string } };
}

const database = createDatabase(inject("databaseUrl"));

afterAll(() => database.$client.end());

function auditOf(workspaceId: string, subjectId: string) {
  return database.$client.begin(async (sql) => {
    await sql`select set_config('huygen.workspace_id', ${workspaceId}, true)`;
    return sql<{ action: string; actorApp: string | null }[]>`
      select action, actor_app as "actorApp" from audit_records
      where workspace_id = ${workspaceId} and subject_id = ${subjectId} order by occurred_at`;
  });
}

async function timeEntries(cookie: string) {
  const { days } = (await (await api.request("/v1/time-entries", { headers: { cookie } })).json()) as {
    days: { entries: Record<string, unknown>[] }[];
  };
  return days.flatMap((day) => day.entries);
}

describe("log_time", () => {
  it("logs time on a project with a duration and returns the entry as the time list gives it", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const { client } = await connect(cookie);

    const result = await client.callTool({
      name: "log_time",
      arguments: { projectId: project.id, date: "2026-12-04", duration: "1:30", note: "Kick-off" },
    });

    expect(result.isError).toBeFalsy();
    const [entry] = await timeEntries(cookie);
    expect(result.structuredContent).toEqual(entry);
    expect(entry).toMatchObject({ date: "2026-12-04", durationMinutes: 90, note: "Kick-off", project: { id: project.id } });
    expect(result.content).toEqual([{ type: "text", text: "Logged 1:30 on Website (Acme) on 4 Dec 2026." }]);
  });

  it("logs time from a start to an end on the date", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const { client } = await connect(cookie);

    const result = await client.callTool({
      name: "log_time",
      arguments: { projectId: project.id, date: "2026-12-04", start: "09:15", end: "10:45" },
    });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ date: "2026-12-04", durationMinutes: 90 });
  });

  it("returns the message of the use case when the time cannot be logged", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const { client } = await connect(cookie);

    const badDuration = await client.callTool({
      name: "log_time",
      arguments: { projectId: project.id, date: "2026-12-04", duration: "soon" },
    });
    const endBeforeStart = await client.callTool({
      name: "log_time",
      arguments: { projectId: project.id, date: "2026-12-04", start: "11:00", end: "10:00" },
    });
    const noTime = await client.callTool({ name: "log_time", arguments: { projectId: project.id, date: "2026-12-04" } });

    expect(badDuration).toMatchObject({ isError: true, content: [{ type: "text", text: "Enter a duration such as 1:30 or 1.5." }] });
    expect(endBeforeStart).toMatchObject({ isError: true, content: [{ type: "text", text: "The end must be later than the start." }] });
    expect(noTime).toMatchObject({
      isError: true,
      content: [{ type: "text", text: "Give a duration, or a start and an end such as 09:00 and 10:30." }],
    });
    expect(await timeEntries(cookie)).toEqual([]);
  });

  it("stores the app that logged the time as its source, which the time list shows", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const { client } = await connect(cookie);

    await client.callTool({ name: "log_time", arguments: { projectId: project.id, date: "2026-12-04", duration: "1" } });

    const [entry] = await timeEntries(cookie);
    expect(entry).toMatchObject({ source: "mcp", sourceApp: "Test Agent" });
  });

  it("writes its audit record with the app that logged the time", async () => {
    const { cookie, session } = await signUp();
    const project = await projectFor(cookie);
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "log_time", arguments: { projectId: project.id, date: "2026-12-04", duration: "1" } });

    const { id } = result.structuredContent as { id: string };
    expect(await auditOf(session.workspaceId, id)).toEqual([{ action: "time_entry.added", actorApp: "Test Agent" }]);
  });
});


async function entryThroughApi(cookie: string, projectId: string, date = "2026-12-04") {
  const response = await post("/v1/time-entries", { projectId, date, duration: "1", note: "Draft" }, cookie);
  return (await response.json()) as { id: string };
}

describe("update_time_entry", () => {
  it("changes a time entry, returns it as the time list gives it and stores the app as its source", async () => {
    const { cookie, session } = await signUp();
    const project = await projectFor(cookie);
    const { id } = await entryThroughApi(cookie, project.id);
    const { client } = await connect(cookie);

    const result = await client.callTool({
      name: "update_time_entry",
      arguments: { timeEntryId: id, projectId: project.id, date: "2026-12-05", duration: "2:15", note: "Review" },
    });

    expect(result.isError).toBeFalsy();
    const [entry] = await timeEntries(cookie);
    expect(result.structuredContent).toEqual(entry);
    expect(entry).toMatchObject({ id, date: "2026-12-05", durationMinutes: 135, note: "Review", source: "mcp", sourceApp: "Test Agent" });
    expect(result.content).toEqual([{ type: "text", text: "Changed the time entry to 2:15 on Website (Acme) on 5 Dec 2026." }]);
    expect(await auditOf(session.workspaceId, id)).toEqual([
      { action: "time_entry.added", actorApp: null },
      { action: "time_entry.changed", actorApp: "Test Agent" },
    ]);
  });

  it("leaves a time entry on a finalised invoice as it is, with the message the app gives", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const { id } = await entryThroughApi(cookie, project.id, "2026-11-02");
    const draft = (await (await post("/v1/invoices", { clientId: project.client.id, from: "2026-11-01", to: "2026-11-30" }, cookie)).json()) as {
      id: string;
    };
    expect((await send("POST", `/v1/invoices/${draft.id}/finalise?today=2026-12-10`, {}, cookie)).status).toBe(200);
    const { client } = await connect(cookie);

    const result = await client.callTool({
      name: "update_time_entry",
      arguments: { timeEntryId: id, projectId: project.id, date: "2026-11-02", duration: "3" },
    });

    expect(result).toMatchObject({
      isError: true,
      content: [{ type: "text", text: "This time entry is on an invoice and can no longer be changed or deleted." }],
    });
    expect(await timeEntries(cookie)).toMatchObject([{ id, durationMinutes: 60, source: "api" }]);
  });
});

describe("create_client", () => {
  it("adds a client as the app does and returns it as the REST API gives it", async () => {
    const { cookie, session } = await signUp();
    const { client } = await connect(cookie);

    const result = await client.callTool({
      name: "create_client",
      arguments: { ...acme, vatNumber: "NL987654321B01", invoiceEmailAddresses: ["billing@acme.example"] },
    });

    expect(result.isError).toBeFalsy();
    const { clients } = (await (await api.request("/v1/clients", { headers: { cookie } })).json()) as { clients: { id: string }[] };
    expect(result.structuredContent).toEqual({ ...clients[0], vatWarning: null });
    expect(clients[0]).toMatchObject({ name: "Acme", vatNumber: "NL987654321B01", invoiceEmailAddresses: ["billing@acme.example"] });
    expect(result.content).toEqual([{ type: "text", text: "Added the client Acme." }]);
    expect(await auditOf(session.workspaceId, clients[0]!.id)).toEqual([{ action: "client.added", actorApp: "Test Agent" }]);
  });

  it("refuses the details the app refuses, with the app's messages", async () => {
    const { cookie } = await signUp();
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "create_client", arguments: { ...acme, name: " ", country: "Netherlands" } });

    expect(result).toMatchObject({
      isError: true,
      content: [{ type: "text", text: "A client needs a name. A client needs a country as a two-letter ISO code, such as NL." }],
    });
  });
});

describe("the input schemas of the tools", () => {
  it("use neither oneOf nor const, which some agents drop together with every field", async () => {
    const { cookie } = await signUp();
    const { client } = await connect(cookie);

    const { tools } = await client.listTools();

    expect(tools.length).toBeGreaterThan(0);
    for (const tool of tools) {
      const schema = JSON.stringify(tool.inputSchema);
      expect(schema, tool.name).not.toContain('"oneOf"');
      expect(schema, tool.name).not.toContain('"const"');
    }
    const createClient = tools.find(({ name }) => name === "create_client")!;
    expect(Object.keys(createClient.inputSchema.properties!)).toContain("name");
  });
});

describe("create_client with a fixed tax treatment", () => {
  it("accepts exempt with a reason and a treatment without one", async () => {
    const { cookie } = await signUp();
    const { client } = await connect(cookie);

    const exempt = await client.callTool({
      name: "create_client",
      arguments: { ...acme, fixedTaxTreatment: { kind: "exempt", reason: "Medical care" } },
    });
    const reverseCharge = await client.callTool({
      name: "create_client",
      arguments: { ...acme, name: "Beta", fixedTaxTreatment: { kind: "reverse_charge" } },
    });

    expect(exempt.structuredContent).toMatchObject({ fixedTaxTreatment: { kind: "exempt", reason: "Medical care" } });
    expect(reverseCharge.structuredContent).toMatchObject({ fixedTaxTreatment: { kind: "reverse_charge" } });
  });

  it("refuses exempt without a reason with the app's message", async () => {
    const { cookie } = await signUp();
    const { client } = await connect(cookie);

    for (const fixedTaxTreatment of [{ kind: "exempt" }, { kind: "exempt", reason: "" }]) {
      const result = await client.callTool({ name: "create_client", arguments: { ...acme, fixedTaxTreatment } });
      expect(result).toMatchObject({
        isError: true,
        content: [{ type: "text", text: "An exempt treatment needs the reason that goes on the invoice." }],
      });
    }
  });
});

describe("create_project", () => {
  it("adds a project for a client with an hourly rate and returns it as the REST API gives it", async () => {
    const { cookie, session } = await signUp();
    const acmeClient = (await (await post("/v1/clients", acme, cookie)).json()) as { id: string };
    const { client } = await connect(cookie);

    const result = await client.callTool({
      name: "create_project",
      arguments: { clientId: acmeClient.id, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" } },
    });

    expect(result.isError).toBeFalsy();
    const { projects } = (await (await api.request("/v1/projects", { headers: { cookie } })).json()) as { projects: { id: string }[] };
    expect(result.structuredContent).toEqual(projects[0]);
    expect(projects[0]).toMatchObject({ name: "Website", client: { id: acmeClient.id }, hourlyRate: { amount: 9550, currency: "EUR" } });
    expect(result.content).toEqual([{ type: "text", text: "Added the project Website for Acme at €95.50 per hour." }]);
    expect(await auditOf(session.workspaceId, projects[0]!.id)).toEqual([{ action: "project.added", actorApp: "Test Agent" }]);
  });

  it("refuses a rate in another currency than the client's, with the app's message", async () => {
    const { cookie } = await signUp();
    const acmeClient = (await (await post("/v1/clients", acme, cookie)).json()) as { id: string };
    const { client } = await connect(cookie);

    const result = await client.callTool({
      name: "create_project",
      arguments: { clientId: acmeClient.id, name: "Website", hourlyRate: { amount: 9550, currency: "USD" } },
    });

    expect(result).toMatchObject({ isError: true, content: [{ type: "text", text: "An hourly rate is in the client's currency, EUR." }] });
  });
});

describe("the source of time on an invoice", () => {
  it("never appears on the PDF or in the e-invoice", async () => {
    const { cookie } = await signUp();
    const settings = {
      companyName: "Studio Huygens",
      street: "Herengracht 1",
      postalCode: "1015 BA",
      city: "Amsterdam",
      country: "NL",
      vatNumber: "NL123456789B01",
      defaultVatRate: "21",
      taxName: "BTW",
      paymentTermDays: 30,
    };
    expect((await send("PUT", "/v1/workspace/settings", settings, cookie)).status).toBe(200);
    const project = await projectFor(cookie);
    const { client } = await connect(cookie);
    await client.callTool({ name: "log_time", arguments: { projectId: project.id, date: "2026-11-03", duration: "1:30", note: "Kick-off" } });
    const draft = (await (await post("/v1/invoices", { clientId: project.client.id, from: "2026-11-01", to: "2026-11-30" }, cookie)).json()) as {
      id: string;
    };
    expect((await send("POST", `/v1/invoices/${draft.id}/finalise?today=2026-12-10`, {}, cookie)).status).toBe(200);

    const pdfBytes = new Uint8Array(await (await api.request(`/v1/invoices/${draft.id}/pdf`, { headers: { cookie } })).arrayBuffer());
    const pdf = (await extractText(await getDocumentProxy(pdfBytes), { mergePages: true })).text;
    const xml = await (await api.request(`/v1/invoices/${draft.id}/xml`, { headers: { cookie } })).text();

    expect(pdf).toContain("Kick-off");
    expect(xml).toContain("Studio Huygens");
    for (const document of [pdf, xml]) {
      expect(document).not.toContain("Test Agent");
      expect(document).not.toContain("MCP");
    }
  }, 30_000);
});

describe("an app with read only access", () => {
  it("is refused every writing tool and changes nothing", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const { client } = await connect(cookie, "read_only");

    for (const name of ["log_time", "update_time_entry", "create_client", "create_project"]) {
      const result = await client.callTool({ name, arguments: { projectId: project.id, date: "2026-12-04", duration: "1" } });
      expect(result).toMatchObject({ isError: true, content: [{ type: "text", text: expect.stringContaining(`${name} is refused`) }] });
    }
    expect(await timeEntries(cookie)).toEqual([]);
  });
});
