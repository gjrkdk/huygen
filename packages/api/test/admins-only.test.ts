import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { api, joined, signUp } from "./api";
import { connect } from "./mcp-client";

const invoices = "Only the owner and admins work with invoices.";
const settings = "Only the owner and admins work with the workspace settings.";
const imports = "Only the owner and admins import.";
const team = "Only the owner and admins work with the team.";
const projects = "Only the owner and admins add or change projects and their rates.";

const id = randomUUID();

const refused: [string, string, string, unknown?][] = [
  ["GET", "/v1/invoices?today=2026-12-10", invoices],
  ["POST", "/v1/invoices", invoices, { clientId: id, from: "2026-11-01", to: "2026-11-30" }],
  ["GET", `/v1/invoices/${id}?today=2026-12-10`, invoices],
  ["PATCH", `/v1/invoices/${id}`, invoices, {}],
  ["DELETE", `/v1/invoices/${id}`, invoices],
  ["POST", `/v1/invoices/${id}/finalise?today=2026-12-10`, invoices, {}],
  ["POST", `/v1/invoices/${id}/credit?today=2026-12-10`, invoices, {}],
  ["POST", `/v1/invoices/${id}/sends`, invoices, {}],
  ["GET", `/v1/invoices/${id}/email`, invoices],
  ["POST", `/v1/invoices/${id}/email`, invoices, { recipients: ["client@example.com"] }],
  ["PUT", `/v1/invoices/${id}/payment`, invoices, { paidOn: "2026-12-01" }],
  ["DELETE", `/v1/invoices/${id}/payment`, invoices],
  ["GET", `/v1/invoices/${id}/pdf`, invoices],
  ["GET", `/v1/invoices/${id}/xml`, invoices],
  ["POST", `/v1/invoices/${id}/lines`, invoices, { description: "Hosting", quantity: "1", unitPrice: { amount: 1000, currency: "EUR" } }],
  ["PATCH", `/v1/invoices/${id}/lines/${id}`, invoices, {}],
  ["DELETE", `/v1/invoices/${id}/lines/${id}`, invoices],
  ["DELETE", `/v1/invoices/${id}/time-entries/${id}`, invoices],
  ["PUT", `/v1/invoices/${id}/line-order`, invoices, { lineIds: [] }],
  ["GET", `/v1/invoices/${id}/peppol-sending`, invoices],
  ["POST", `/v1/invoices/${id}/peppol-sending`, invoices, {}],
  ["GET", `/v1/invoices/${id}/peppol-recipient`, invoices],
  ["GET", "/v1/workspace/settings", settings],
  ["PUT", "/v1/workspace/settings", settings, { companyName: "Acme", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 }],
  ["GET", "/v1/workspace/invoice-rounding", settings],
  ["PUT", "/v1/workspace/invoice-rounding", settings, { stepMinutes: 15, direction: "up" }],
  ["GET", "/v1/workspace/invoice-numbering?today=2026-12-10", settings],
  ["PUT", "/v1/workspace/invoice-numbering?today=2026-12-10", settings, { prefix: "INV-", nextNumber: 1 }],
  ["GET", "/v1/workspace/peppol-connection", settings],
  ["POST", "/v1/workspace/peppol-connection", settings, {}],
  ["GET", "/v1/imports", imports],
  ["POST", "/v1/imports/harvest", imports, { token: "token", accountId: "1" }],
  ["POST", "/v1/imports/csv/columns", imports, { file: "Date,Project,Hours\n2026-11-02,Website,1" }],
  ["POST", "/v1/imports/csv", imports, { file: "Date,Project,Hours\n2026-11-02,Website,1", tool: "Toggl", mapping: { date: "Date", project: "Project", duration: "Hours" } }],
  ["GET", `/v1/imports/${id}`, imports],
  ["PATCH", `/v1/imports/${id}`, imports, {}],
  ["POST", `/v1/imports/${id}/confirm`, imports, {}],
  ["POST", `/v1/imports/${id}/undo`, imports, {}],
  ["GET", "/v1/team", team],
  ["POST", "/v1/team/invitations", team, { email: "colleague@example.com", role: "member" }],
  ["DELETE", `/v1/team/invitations/${id}`, team],
  ["POST", `/v1/team/members/${id}/rates`, team, { hourlyRate: { amount: 12000, currency: "EUR" } }],
  ["PUT", `/v1/projects/${id}/billing-mode`, projects, { billingMode: "person" }],
  ["POST", `/v1/projects/${id}/members/${id}/rates`, projects, { hourlyRate: { amount: 12000, currency: "EUR" } }],
];

async function member() {
  const owner = await signUp();
  return joined(owner.cookie, "member");
}

describe("a member's session on what only the owner and admins may do", () => {
  it.each(refused)("refuses %s %s with the use case's message", async (method, path, message, body) => {
    const { cookie } = await member();

    const response = await api.request(path, {
      method,
      headers: { cookie, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: message });
  });

  it("still lists the clients by name, without the workspace settings", async () => {
    const { cookie } = await member();

    const response = await api.request("/v1/clients", { headers: { cookie } });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ clients: [], viesChecksApply: false });
  });
});

describe("a member's MCP app on the invoice tools", () => {
  it.each([
    ["list_invoices", { today: "2026-12-10" }],
    ["get_invoice", { invoiceId: id, today: "2026-12-10" }],
    ["create_invoice_draft", { clientId: id, from: "2026-11-01", to: "2026-11-30", today: "2026-12-10" }],
    ["finalise_invoice", { invoiceId: id, today: "2026-12-10" }],
    ["credit_invoice", { invoiceId: id, today: "2026-12-10" }],
    ["send_invoice", { invoiceId: id, via: "email" }],
    ["mark_invoice_paid", { invoiceId: id, paidOn: "2026-12-01", today: "2026-12-10" }],
  ])("refuses %s with the clear message", async (name, args) => {
    const { client } = await connect((await member()).cookie);

    const result = await client.callTool({ name, arguments: args });

    expect(result).toMatchObject({ isError: true, content: [{ type: "text", text: invoices }] });
  });
});
