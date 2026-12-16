import type { Client } from "@modelcontextprotocol/client";
import { beforeAll, describe, expect, it } from "vitest";
import { joined, send, signUp } from "./api";
import { connect } from "./mcp-client";

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

let ownerCookie: string;
let member: Client;
let clientId: string;
let projectId: string;
let ownersEntryId: string;

async function created(path: string, body: unknown) {
  const response = await send("POST", path, body, ownerCookie);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

beforeAll(async () => {
  ownerCookie = (await signUp()).cookie;
  const { cookie } = await joined(ownerCookie, "member");
  member = (await connect(cookie)).client;
  clientId = await created("/v1/clients", acme);
  projectId = await created("/v1/projects", { clientId, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" } });
  ownersEntryId = await created("/v1/time-entries", { projectId, date: "2026-12-14", duration: "3:00" });
});

describe("a member's app", () => {
  it("reads the clients by name only", async () => {
    const result = await member.callTool({ name: "list_clients", arguments: {} });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ clients: [{ id: clientId, name: "Acme" }] });
    expect(result.content).toEqual([{ type: "text", text: "The workspace has 1 client: Acme." }]);
  });

  it("reads the projects without rates", async () => {
    const result = await member.callTool({ name: "list_projects", arguments: {} });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({
      projects: [{ id: projectId, name: "Website", client: { id: clientId, name: "Acme" }, tasks: [] }],
    });
    expect(result.content).toEqual([{ type: "text", text: "The workspace has 1 project: Website for Acme." }]);
  });

  it("logs time that comes back without a rate", async () => {
    const result = await member.callTool({ name: "log_time", arguments: { projectId, date: "2026-12-15", duration: "1:00" } });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ durationMinutes: 60 });
    expect(result.structuredContent).not.toHaveProperty("hourlyRate");
  });

  it("sums only the member's own time, without amounts", async () => {
    const result = await member.callTool({ name: "get_time_summary", arguments: { from: "2026-12-01", to: "2026-12-31" } });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ minutes: 60 });
    expect(JSON.stringify(result)).not.toContain("amounts");
    expect(result.content).toEqual([
      { type: "text", text: "1:00 h from 1 Dec 2026 to 31 Dec 2026, of which 1:00 h billable.\nAcme: 1:00 h, 1:00 h billable\n  Website: 1:00 h, 1:00 h billable" },
    ]);
  });

  it("cannot change the time of someone else", async () => {
    const result = await member.callTool({
      name: "update_time_entry",
      arguments: { timeEntryId: ownersEntryId, projectId, date: "2026-12-14", duration: "0:15" },
    });

    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
  });

  it.each([
    ["list_unbilled_time", "Only the owner and admins work with invoices.", () => ({})],
    ["create_client", "Only the owner and admins add or change clients.", () => acme],
    ["create_project", "Only the owner and admins add or change projects and their rates.", () => ({ clientId, name: "Intranet", hourlyRate: { amount: 9550, currency: "EUR" } })],
  ])("is refused on %s with the use case's message", async (name, message, args) => {
    const result = await member.callTool({ name, arguments: args() });

    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: "text", text: message }]);
  });
});
