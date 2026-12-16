import { beforeAll, describe, expect, it } from "vitest";
import { get, joined, send, signUp } from "./api";

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

interface Entry {
  id: string;
  person: { id: string; name: string };
}

let ownerCookie: string;
let adminCookie: string;
let memberCookie: string;
let ownerId: string;
let memberId: string;
let projectId: string;

async function created(path: string, body: unknown, cookie = ownerCookie) {
  const response = await send("POST", path, body, cookie);
  expect(response.status).toBe(201);
  return (await response.json()) as Entry;
}

async function entriesSeenBy(cookie: string, query = "") {
  const response = await get(`/v1/time-entries${query}`, { cookie });
  expect(response.status).toBe(200);
  const { days } = (await response.json()) as { days: { entries: Entry[] }[] };
  return days.flatMap((day) => day.entries);
}

beforeAll(async () => {
  const owner = await signUp();
  ownerCookie = owner.cookie;
  ownerId = owner.session.user.id;
  adminCookie = (await joined(ownerCookie, "admin")).cookie;
  const member = await joined(ownerCookie, "member");
  memberCookie = member.cookie;
  memberId = member.session.user.id;
  const client = await created("/v1/clients", acme);
  projectId = (await created("/v1/projects", { clientId: client.id, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" } })).id;
});

describe("an admin's token", () => {
  it("logs time for a member, sees it with the member's name and filters the list and the week by person", async () => {
    const logged = await created("/v1/time-entries", { projectId, personId: memberId, date: "2026-12-14", duration: "1:30" }, adminCookie);
    await created("/v1/time-entries", { projectId, date: "2026-12-14", duration: "1:00" });

    const everyone = await entriesSeenBy(adminCookie);
    const ofMember = await entriesSeenBy(adminCookie, `?personId=${memberId}`);
    const week = await get(`/v1/time-entries/week?date=2026-12-14&personId=${memberId}`, { cookie: adminCookie });

    expect(logged.person).toEqual({ id: memberId, name: "Grace Hopper" });
    expect(everyone.map(({ person }) => person.id).sort()).toEqual([memberId, ownerId].sort());
    expect(ofMember.map(({ id }) => id)).toEqual([logged.id]);
    expect(((await week.json()) as { totalMinutes: number }).totalMinutes).toBe(90);
  });

  it("changes and deletes a member's time", async () => {
    const entry = await created("/v1/time-entries", { projectId, date: "2026-12-10", duration: "1:00" }, memberCookie);

    const changed = await send("PUT", `/v1/time-entries/${entry.id}`, { projectId, date: "2026-12-11", duration: "2:00" }, adminCookie);
    const deleted = await send("DELETE", `/v1/time-entries/${entry.id}`, undefined, adminCookie);

    expect(changed.status).toBe(200);
    expect(((await changed.json()) as Entry).person.id).toBe(memberId);
    expect(deleted.status).toBe(204);
  });
});

describe("a member's token", () => {
  const refusal = { error: "Only the owner and admins work with the time of others." };

  it("cannot log time for anyone else", async () => {
    const response = await send("POST", "/v1/time-entries", { projectId, personId: ownerId, date: "2026-12-14", duration: "1:00" }, memberCookie);

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual(refusal);
  });

  it("cannot read the time of anyone else", async () => {
    const list = await get(`/v1/time-entries?personId=${ownerId}`, { cookie: memberCookie });
    const week = await get(`/v1/time-entries/week?date=2026-12-14&personId=${ownerId}`, { cookie: memberCookie });

    expect(list.status).toBe(403);
    expect(await list.json()).toEqual(refusal);
    expect(week.status).toBe(403);
  });

  it("cannot change or delete someone else's time", async () => {
    const entry = await created("/v1/time-entries", { projectId, date: "2026-12-09", duration: "1:00" }, adminCookie);

    expect((await send("PUT", `/v1/time-entries/${entry.id}`, { projectId, date: "2026-12-09", duration: "0:30" }, memberCookie)).status).toBe(404);
    expect((await send("DELETE", `/v1/time-entries/${entry.id}`, undefined, memberCookie)).status).toBe(404);
  });
});
