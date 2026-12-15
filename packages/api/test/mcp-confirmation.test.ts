import { createDatabase } from "@huygen/domain";
import { afterAll, describe, expect, inject, it } from "vitest";
import { api, post, send, signUp } from "./api";
import { connect } from "./mcp-client";

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

const database = createDatabase(inject("databaseUrl"));

afterAll(() => database.$client.end());

async function projectFor(cookie: string) {
  const client = (await (await post("/v1/clients", acme, cookie)).json()) as { id: string };
  const project = await post("/v1/projects", { clientId: client.id, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" } }, cookie);
  return (await project.json()) as { id: string; client: { id: string } };
}

async function entryOn(cookie: string, projectId: string, date = "2026-12-04") {
  const response = await post("/v1/time-entries", { projectId, date, duration: "1:30", note: "Kick-off" }, cookie);
  return (await response.json()) as { id: string };
}

function inWorkspaceOf<T>(workspaceId: string, work: (sql: typeof database.$client) => Promise<T>) {
  return database.$client.begin(async (sql) => {
    await sql`select set_config('huygen.workspace_id', ${workspaceId}, true)`;
    return work(sql as unknown as typeof database.$client);
  });
}

function auditOf(workspaceId: string, subjectId: string) {
  return inWorkspaceOf(
    workspaceId,
    (sql) => sql<{ action: string; actorApp: string | null }[]>`
      select action, actor_app as "actorApp" from audit_records
      where workspace_id = ${workspaceId} and subject_id = ${subjectId} order by occurred_at`,
  );
}

async function timeEntries(cookie: string) {
  const { days } = (await (await api.request("/v1/time-entries", { headers: { cookie } })).json()) as {
    days: { entries: Record<string, unknown>[] }[];
  };
  return days.flatMap((day) => day.entries);
}

describe("delete_time_entry without a confirmation code", () => {
  it("changes nothing and returns a preview of the entry with a confirmation code", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const { id } = await entryOn(cookie, project.id);
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "delete_time_entry", arguments: { timeEntryId: id } });

    expect(result.isError).toBeFalsy();
    const entries = await timeEntries(cookie);
    expect(entries).toHaveLength(1);
    const { confirmation, ...preview } = result.structuredContent as { confirmation: { code: string; expiresAt: string } };
    expect(preview).toEqual({ deleted: false, timeEntry: entries[0] });
    expect(confirmation.code).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    expect(new Date(confirmation.expiresAt).getTime() - Date.now()).toBeGreaterThan(9 * 60_000);
    expect(new Date(confirmation.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(10 * 60_000);
    expect(result.content).toEqual([
      {
        type: "text",
        text: `Deleting this time entry cannot be undone: 1:30 on Website (Acme) on 4 Dec 2026, note "Kick-off". Nothing has been deleted yet. To delete it, ask the user and call delete_time_entry again with the confirmation code ${confirmation.code} within 10 minutes.`,
      },
    ]);
  });
});

type Client = Awaited<ReturnType<typeof connect>>["client"];

async function codeFor(client: Client, timeEntryId: string) {
  const preview = await client.callTool({ name: "delete_time_entry", arguments: { timeEntryId } });
  return (preview.structuredContent as { confirmation: { code: string } }).confirmation.code;
}

function refusal(text: string) {
  return { isError: true, content: [{ type: "text", text }] };
}

const askAgain = "Call the tool again without a code for a new preview and code.";

describe("delete_time_entry on a running timer", () => {
  it("previews it as a running timer", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const started = await send("POST", "/v1/timer", { projectId: project.id, date: "2026-12-04" }, cookie);
    const { id } = (await started.json()) as { id: string };
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "delete_time_entry", arguments: { timeEntryId: id } });

    expect(result.content).toEqual([
      expect.objectContaining({ text: expect.stringMatching(/^Deleting this time entry cannot be undone: a running timer on Website \(Acme\) on 4 Dec 2026\. /) }),
    ]);
  });
});

describe("delete_time_entry with a confirmation code", () => {
  it("carries the destructive hint, so the client asks the user as well", async () => {
    const { cookie } = await signUp();
    const { client } = await connect(cookie);

    const { tools } = await client.listTools();

    expect(tools.find(({ name }) => name === "delete_time_entry")?.annotations).toMatchObject({ destructiveHint: true, readOnlyHint: false });
  });

  it("deletes the entry it previewed and writes the audit record with the app", async () => {
    const { cookie, session } = await signUp();
    const project = await projectFor(cookie);
    const { id } = await entryOn(cookie, project.id);
    const [shown] = await timeEntries(cookie);
    const { client } = await connect(cookie);
    const code = await codeFor(client, id);

    const result = await client.callTool({ name: "delete_time_entry", arguments: { timeEntryId: id, confirmationCode: code } });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({ deleted: true, timeEntry: shown });
    expect(result.content).toEqual([{ type: "text", text: `Deleted the time entry of 1:30 on Website (Acme) on 4 Dec 2026, note "Kick-off".` }]);
    expect(await timeEntries(cookie)).toEqual([]);
    expect(await auditOf(session.workspaceId, id)).toEqual([
      { action: "time_entry.added", actorApp: null },
      { action: "time_entry.deleted", actorApp: "Test Agent" },
    ]);
  });

  it("refuses a code it never gave", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const { id } = await entryOn(cookie, project.id);
    const { client } = await connect(cookie);
    await codeFor(client, id);

    const result = await client.callTool({ name: "delete_time_entry", arguments: { timeEntryId: id, confirmationCode: "not-a-code" } });

    expect(result).toMatchObject(refusal(`This confirmation code is not valid for this action. ${askAgain}`));
    expect(await timeEntries(cookie)).toHaveLength(1);
  });

  it("refuses the code of another time entry", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const first = await entryOn(cookie, project.id);
    const second = await entryOn(cookie, project.id, "2026-12-05");
    const { client } = await connect(cookie);
    const codeOfFirst = await codeFor(client, first.id);

    const result = await client.callTool({ name: "delete_time_entry", arguments: { timeEntryId: second.id, confirmationCode: codeOfFirst } });

    expect(result).toMatchObject(refusal(`This confirmation code is not valid for this action. ${askAgain}`));
    expect(await timeEntries(cookie)).toHaveLength(2);
  });

  it("refuses the code of another user's preview", async () => {
    const owner = await signUp();
    const project = await projectFor(owner.cookie);
    const { id } = await entryOn(owner.cookie, project.id);
    const ownersCode = await codeFor((await connect(owner.cookie)).client, id);
    const stranger = await signUp();
    const { client } = await connect(stranger.cookie);

    const result = await client.callTool({ name: "delete_time_entry", arguments: { timeEntryId: id, confirmationCode: ownersCode } });

    expect(result).toMatchObject(refusal(`This confirmation code is not valid for this action. ${askAgain}`));
    expect(await timeEntries(owner.cookie)).toHaveLength(1);
  });

  it("refuses a code that was used before", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const { id } = await entryOn(cookie, project.id);
    const { client } = await connect(cookie);
    const code = await codeFor(client, id);
    await client.callTool({ name: "delete_time_entry", arguments: { timeEntryId: id, confirmationCode: code } });

    const result = await client.callTool({ name: "delete_time_entry", arguments: { timeEntryId: id, confirmationCode: code } });

    expect(result).toMatchObject(refusal(`This confirmation code has already been used. ${askAgain}`));
  });

  it("refuses a code after 10 minutes", async () => {
    const { cookie, session } = await signUp();
    const project = await projectFor(cookie);
    const { id } = await entryOn(cookie, project.id);
    const { client } = await connect(cookie);
    const code = await codeFor(client, id);
    await inWorkspaceOf(session.workspaceId, (sql) => sql`update confirmations set expires_at = now() - interval '1 second'`);

    const result = await client.callTool({ name: "delete_time_entry", arguments: { timeEntryId: id, confirmationCode: code } });

    expect(result).toMatchObject(refusal(`This confirmation code has expired: a code is valid for 10 minutes. ${askAgain}`));
    expect(await timeEntries(cookie)).toHaveLength(1);
  });

  it("refuses a code when the entry changed after the preview, and gives a new one", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const { id } = await entryOn(cookie, project.id);
    const { client } = await connect(cookie);
    const code = await codeFor(client, id);
    await send("PUT", `/v1/time-entries/${id}`, { projectId: project.id, date: "2026-12-04", duration: "3", note: "Kick-off" }, cookie);

    const refused = await client.callTool({ name: "delete_time_entry", arguments: { timeEntryId: id, confirmationCode: code } });
    const newCode = await codeFor(client, id);
    const deleted = await client.callTool({ name: "delete_time_entry", arguments: { timeEntryId: id, confirmationCode: newCode } });

    expect(refused).toMatchObject(
      refusal(`What this confirmation code previewed has changed since, so it no longer confirms anything. ${askAgain}`),
    );
    expect(deleted.structuredContent).toMatchObject({ deleted: true, timeEntry: { id, durationMinutes: 180 } });
  });
});

describe("delete_time_entry on a finalised invoice", () => {
  it("gives no preview or code, with the message the app gives", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const { id } = await entryOn(cookie, project.id, "2026-11-02");
    const draft = (await (await post("/v1/invoices", { clientId: project.client.id, from: "2026-11-01", to: "2026-11-30" }, cookie)).json()) as {
      id: string;
    };
    expect((await send("POST", `/v1/invoices/${draft.id}/finalise?today=2026-12-10`, {}, cookie)).status).toBe(200);
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "delete_time_entry", arguments: { timeEntryId: id } });

    expect(result).toMatchObject(refusal("This time entry is on an invoice and can no longer be changed or deleted."));
    expect(await timeEntries(cookie)).toMatchObject([{ id }]);
  });

  it("refuses a code when the entry went onto an invoice after the preview", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const { id } = await entryOn(cookie, project.id, "2026-11-02");
    const { client } = await connect(cookie);
    const code = await codeFor(client, id);
    await post("/v1/invoices", { clientId: project.client.id, from: "2026-11-01", to: "2026-11-30" }, cookie);

    const result = await client.callTool({ name: "delete_time_entry", arguments: { timeEntryId: id, confirmationCode: code } });

    expect(result).toMatchObject(refusal("This time entry is on an invoice and can no longer be changed or deleted."));
    expect(await timeEntries(cookie)).toMatchObject([{ id }]);
  });
});

describe("delete_time_entry for an app with read only access", () => {
  it("is refused without a preview or a code", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const { id } = await entryOn(cookie, project.id);
    const { client } = await connect(cookie, "read_only");

    const result = await client.callTool({ name: "delete_time_entry", arguments: { timeEntryId: id } });

    expect(result).toMatchObject({ isError: true, content: [{ type: "text", text: expect.stringContaining("delete_time_entry is refused") }] });
    expect(result.structuredContent).toBeUndefined();
  });
});
