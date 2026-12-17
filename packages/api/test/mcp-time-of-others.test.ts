import type { Client } from "@modelcontextprotocol/client";
import { createDatabase } from "@huygen/domain";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { joined, send, signUp } from "./api";
import { connect } from "./mcp-client";

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

let ownerCookie: string;
let ownerId: string;
let ownerEmail: string;
let memberId: string;
let memberCookie: string;
let admin: Client;
let member: Client;
let projectId: string;
let ownersEntryId: string;

const database = createDatabase(inject("databaseUrl"));

afterAll(() => database.$client.end());

async function created(path: string, body: unknown, cookie = ownerCookie) {
  const response = await send("POST", path, body, cookie);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

beforeAll(async () => {
  const owner = await signUp();
  ownerCookie = owner.cookie;
  ownerId = owner.session.user.id;
  ownerEmail = owner.email;
  admin = (await connect((await joined(ownerCookie, "admin")).cookie)).client;
  const joinedMember = await joined(ownerCookie, "member");
  memberId = joinedMember.session.user.id;
  memberCookie = joinedMember.cookie;
  member = (await connect(joinedMember.cookie)).client;
  const clientId = await created("/v1/clients", acme);
  projectId = await created("/v1/projects", { clientId, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" } });
  ownersEntryId = await created("/v1/time-entries", { projectId, date: "2026-12-01", duration: "1:00" });
});

describe("an admin's app", () => {
  it("lists the members of the workspace with their user id", async () => {
    const result = await admin.callTool({ name: "list_team", arguments: {} });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      members: expect.arrayContaining([expect.objectContaining({ userId: memberId, name: "Grace Hopper", role: "member" })]),
    });
  });

  it("logs time for a member and says for whom", async () => {
    const result = await admin.callTool({ name: "log_time", arguments: { projectId, personId: memberId, date: "2026-12-14", duration: "1:30" } });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ person: { id: memberId, name: "Grace Hopper" }, hourlyRate: { amount: 9550, currency: "EUR" } });
    expect(result.content).toEqual([{ type: "text", text: "Logged 1:30 on Website (Acme) on 14 Dec 2026 for Grace Hopper." }]);
  });

  it("changes a member's time", async () => {
    const entryId = await created("/v1/time-entries", { projectId, date: "2026-12-10", duration: "1:00" }, memberCookie);

    const result = await admin.callTool({ name: "update_time_entry", arguments: { timeEntryId: entryId, projectId, date: "2026-12-11", duration: "2:00" } });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ person: { id: memberId, name: "Grace Hopper" }, date: "2026-12-11", durationMinutes: 120 });
  });

  it("names someone without a name by their email address", async () => {
    await database.$client`update users set name = '' where id = ${ownerId}`;
    const result = await admin.callTool({ name: "log_time", arguments: { projectId, personId: ownerId, date: "2026-12-14", duration: "1:00" } });

    expect(result.isError).toBeFalsy();
    expect(result.content).toEqual([{ type: "text", text: `Logged 1:00 on Website (Acme) on 14 Dec 2026 for ${ownerEmail}.` }]);
  });

  it("deletes a member's time after a confirmation", async () => {
    const entryId = await created("/v1/time-entries", { projectId, date: "2026-12-09", duration: "1:00" }, memberCookie);

    const preview = await admin.callTool({ name: "delete_time_entry", arguments: { timeEntryId: entryId } });
    const { code } = (preview.structuredContent as { confirmation: { code: string } }).confirmation;
    const result = await admin.callTool({ name: "delete_time_entry", arguments: { timeEntryId: entryId, confirmationCode: code } });

    expect(preview.structuredContent).toMatchObject({ deleted: false, timeEntry: { id: entryId, person: { id: memberId } } });
    expect(result.structuredContent).toMatchObject({ deleted: true, timeEntry: { id: entryId } });
  });
});

describe("a member's app", () => {
  it.each([
    ["log_time", () => ({ projectId, personId: ownerId, date: "2026-12-14", duration: "1:00" }), "Only the owner and admins work with the time of others."],
    ["list_team", () => ({}), "Only the owner and admins work with the team."],
    ["update_time_entry", () => ({ timeEntryId: ownersEntryId, projectId, date: "2026-12-01", duration: "0:30" }), "There is no such time entry."],
    ["delete_time_entry", () => ({ timeEntryId: ownersEntryId }), "There is no such time entry."],
  ])("is refused on %s for someone else", async (name, args, message) => {
    const result = await member.callTool({ name, arguments: args() });

    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: "text", text: message }]);
  });
});
