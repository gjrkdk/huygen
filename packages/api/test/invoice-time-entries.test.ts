import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { get, send, signUp } from "./api";

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };
const euros = (amount: number) => ({ amount, currency: "EUR" });

interface Line {
  id: string;
  description: string;
  minutes: number;
  amount: unknown;
  entries: { id: string }[];
}

interface Draft {
  id: string;
  lines: Line[];
}

async function draftWithTwoEntries(cookie: string) {
  const client = (await (await send("POST", "/v1/clients", acme, cookie)).json()) as { id: string };
  const project = (await (
    await send("POST", "/v1/projects", { clientId: client.id, name: "Website", hourlyRate: euros(11000) }, cookie)
  ).json()) as { id: string };
  const entries: { id: string }[] = [];
  for (const [date, duration] of [["2026-11-02", "3:45"], ["2026-11-03", "2:00"]]) {
    const response = await send("POST", "/v1/time-entries", { projectId: project.id, date, duration }, cookie);
    entries.push((await response.json()) as { id: string });
  }
  const draft = (await (
    await send("POST", "/v1/invoices", { clientId: client.id, from: "2026-11-01", to: "2026-11-30" }, cookie)
  ).json()) as Draft;
  return { draft, entries: entries as [{ id: string }, { id: string }] };
}

describe("DELETE /v1/invoices/{id}/time-entries/{timeEntryId}", () => {
  it("takes a time entry off a draft, and the unchanged line recalculates", async () => {
    const { cookie } = await signUp();
    const { draft, entries } = await draftWithTwoEntries(cookie);

    const response = await send("DELETE", `/v1/invoices/${draft.id}/time-entries/${entries[1].id}?today=2026-12-10`, undefined, cookie);

    expect(response.status).toBe(200);
    const after = (await response.json()) as Draft;
    expect(after.lines.map(({ minutes, amount, entries }) => ({ minutes, amount, entries: entries.map((entry) => entry.id) }))).toEqual([
      { minutes: 225, amount: euros(41250), entries: [entries[0].id] },
    ]);
    expect(await (await get(`/v1/invoices/${draft.id}?today=2026-12-10`, { cookie })).json()).toEqual(after);
  });

  it("refuses an entry that is not on the draft, the last entry of the last line, and a finalised invoice", async () => {
    const { cookie } = await signUp();
    const { draft, entries } = await draftWithTwoEntries(cookie);
    await send("DELETE", `/v1/invoices/${draft.id}/time-entries/${entries[1].id}`, undefined, cookie);

    const notOn = await send("DELETE", `/v1/invoices/${draft.id}/time-entries/${entries[1].id}`, undefined, cookie);
    const last = await send("DELETE", `/v1/invoices/${draft.id}/time-entries/${entries[0].id}`, undefined, cookie);
    await send("POST", `/v1/invoices/${draft.id}/finalise?today=2026-12-10`, {}, cookie);
    const finalised = await send("DELETE", `/v1/invoices/${draft.id}/time-entries/${entries[0].id}`, undefined, cookie);

    expect(notOn.status).toBe(404);
    expect(await notOn.json()).toEqual({ error: "This time entry is not on the invoice." });
    expect(last.status).toBe(409);
    expect(await last.json()).toEqual({ error: "A draft keeps at least one line. Delete the draft instead." });
    expect(finalised.status).toBe(409);
    expect(await finalised.json()).toEqual({ error: "This invoice is finalised and can no longer be changed or deleted." });
  });

  it("does not touch the drafts of another workspace", async () => {
    const ours = await signUp();
    const theirs = await signUp();
    const { draft, entries } = await draftWithTwoEntries(theirs.cookie);

    const response = await send("DELETE", `/v1/invoices/${draft.id}/time-entries/${entries[0].id}`, undefined, ours.cookie);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "There is no such invoice." });
    expect(await (await get(`/v1/invoices/${draft.id}`, { cookie: theirs.cookie })).json()).toEqual(draft);
  });

  it("refuses a visitor without a session", async () => {
    expect((await send("DELETE", `/v1/invoices/${randomUUID()}/time-entries/${randomUUID()}`, undefined)).status).toBe(401);
  });
});
