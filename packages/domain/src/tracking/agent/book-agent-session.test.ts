import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { portal, projectWithTask, reportingMachine } from "../../../test/agent-sessions";
import { hourWithTimes } from "../../../test/hours";
import { sessionHeaders, testIdentityOptions } from "../../../test/identity";
import { invalidFieldsOf } from "../../../test/invalid-input";
import { colleagueOf } from "../../../test/members";
import { createIdentity, type Actor } from "../../identity/identity";
import { createDraftInvoice } from "../../billing/create-draft-invoice";
import { addProjectRate } from "../add-project-rate";
import { addTimeEntry } from "../add-time-entry";
import { deleteTimeEntry } from "../delete-time-entry";
import { listTimeEntries } from "../list-time-entries";
import { TimeEntryOnInvoice } from "../time-entry-on-invoice";
import type { AgentPlace } from "./agent-events";
import { deleteAgentSession, listAgentSessions } from "./agent-sessions";
import { bookAgentSession, proposeHourOfAgentSession } from "./book-agent-session";
import { AgentSessionAlreadyBooked } from "./session-bookings";
import { AgentSessionNotFound } from "./session-id";
import { chooseProjectFromAgentSession, neverSuggestPlaceOfAgentSession } from "./session-project";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const notes: AgentPlace = { kind: "folder", id: "notes", name: "notes" };
const day = { date: "2026-12-22", timeZone: "Europe/Amsterdam" };

async function user(): Promise<Actor> {
  return (await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })).actor;
}

async function sessionOf(actor: Actor, asked = day) {
  const days = await listAgentSessions(database, actor, asked);
  return days.find(({ date }) => date === asked.date)!.sessions[0]!;
}

async function userWithSession(...stretches: [prompt: string, stop: string, place?: AgentPlace][]) {
  const ada = await user();
  const { report } = await reportingMachine(database, ada);
  for (const [prompt, stop, place = portal] of stretches) {
    await report("prompt", prompt, { place });
    await report("stop", stop, { place });
  }
  const chosen = await projectWithTask(database, ada);
  const { id } = await sessionOf(ada);
  return { ada, report, chosen, id };
}

describe("the hour proposed for a session's day", () => {
  it("runs from the first prompt to the end of the last stretch, rounded outward to 5 minutes, on the project and task of the place", async () => {
    const { ada, chosen, id } = await userWithSession(["09:03:20", "09:10:00"], ["10:00:00", "10:41:01"]);
    await chooseProjectFromAgentSession(database, ada, { id, place: portal, ...chosen });

    expect(await proposeHourOfAgentSession(database, ada, { ...day, id })).toEqual({
      date: "2026-12-22",
      start: "09:00",
      end: "10:45",
      startsAt: new Date("2026-12-22T08:00:00Z"),
      endsAt: new Date("2026-12-22T09:45:00Z"),
      minutes: 105,
      note: null,
      ...chosen,
      overlaps: [],
    });
  });

  it.each([
    ["is at least 5 minutes long when nothing followed the prompt", ["09:05:00", "09:05:00"], { start: "09:05", end: "09:10", minutes: 5 }],
    ["stays on a time that is a multiple of 5 minutes already", ["09:05:00", "09:20:00"], { start: "09:05", end: "09:20", minutes: 15 }],
    ["runs past midnight with a stretch that does", ["23:52:00", "2026-12-23T00:18:00"], { start: "23:50", end: "00:20", minutes: 30 }],
  ] as const)("%s", async (_, [prompt, stop], times) => {
    const { ada, id } = await userWithSession([prompt, stop]);

    expect(await proposeHourOfAgentSession(database, ada, { ...day, id })).toMatchObject({ date: day.date, ...times });
  });

  it("is of that day alone when the session worked on two", async () => {
    const { ada, id } = await userWithSession(["2026-12-21T16:00:00", "2026-12-21T17:00:00"], ["09:00:00", "09:30:00"]);

    expect(await proposeHourOfAgentSession(database, ada, { ...day, id })).toMatchObject({ date: "2026-12-22", start: "09:00", end: "09:30" });
    expect(await proposeHourOfAgentSession(database, ada, { ...day, id, date: "2026-12-21" })).toMatchObject({ date: "2026-12-21", start: "16:00", end: "17:00" });
    await expect(proposeHourOfAgentSession(database, ada, { ...day, id, date: "2026-12-20" })).rejects.toThrow(AgentSessionNotFound);
  });

  it("has no project without a choice for its place, or when the session worked at places that go to different projects", async () => {
    const { ada, chosen, id } = await userWithSession(["09:00:00", "09:30:00"], ["10:00:00", "10:30:00", notes]);
    const project = async () => (await proposeHourOfAgentSession(database, ada, { ...day, id })).projectId;

    expect(await project()).toBeNull();
    await chooseProjectFromAgentSession(database, ada, { id, place: portal, ...chosen });
    expect(await project()).toBeNull();
    await chooseProjectFromAgentSession(database, ada, { id, place: notes, ...chosen });
    expect(await project()).toBe(chosen.projectId);
  });

  it("leaves out the work at a place that is never suggested", async () => {
    const { ada, id } = await userWithSession(["09:00:00", "09:30:00"], ["10:00:00", "10:30:00", notes]);

    await neverSuggestPlaceOfAgentSession(database, ada, { id, place: notes });
    expect(await proposeHourOfAgentSession(database, ada, { ...day, id })).toMatchObject({ start: "09:00", end: "09:30" });

    await neverSuggestPlaceOfAgentSession(database, ada, { id, place: portal });
    await expect(proposeHourOfAgentSession(database, ada, { ...day, id })).rejects.toThrow(AgentSessionNotFound);
  });

  it("names the user's own hours with times that overlap the proposed or the changed times", async () => {
    const { ada, chosen, id } = await userWithSession(["09:00:00", "10:00:00"]);
    await hourWithTimes(database, ada, { projectId: chosen.projectId, startsAt: "2026-12-22T08:45:00Z", endsAt: "2026-12-22T09:15:00Z" });
    await hourWithTimes(database, ada, { projectId: chosen.projectId, startsAt: "2026-12-22T07:30:00Z", endsAt: "2026-12-22T08:00:00Z" });
    await addTimeEntry(database, ada, { projectId: chosen.projectId, date: day.date, duration: "8:00" });
    const colleague = await colleagueOf(database, identity, ada);
    await hourWithTimes(database, colleague, { projectId: chosen.projectId, startsAt: "2026-12-22T08:00:00Z", endsAt: "2026-12-22T09:00:00Z" });
    const overlapsWith = async (changed: object) =>
      (await proposeHourOfAgentSession(database, ada, { ...day, id, ...changed })).overlaps.map(({ start, end, timeEntry }) => `${start} ${end} ${timeEntry.project.name}`);

    expect(await overlapsWith({})).toEqual(["09:45 10:15 Portal"]);
    expect(await overlapsWith({ start: "08:00", end: "09:46" })).toEqual(["08:30 09:00 Portal", "09:45 10:15 Portal"]);
    expect(await overlapsWith({ start: "09:00", end: "09:45" })).toEqual([]);
    expect(await invalidFieldsOf(overlapsWith({ start: "10:00", end: "09:00" }))).toEqual({ end: "The end must be later than the start." });
  });
});

describe("booking a session's day", () => {
  async function userWithBookableSession() {
    const session = await userWithSession(["09:03:00", "09:41:00"]);
    await chooseProjectFromAgentSession(database, session.ada, { id: session.id, place: portal, ...session.chosen });
    return session;
  }

  async function hoursOf(actor: Actor) {
    return (await listTimeEntries(database, actor)).flatMap(({ entries }) => entries);
  }

  it("adds the proposed hour as the user's own, from an agent session, at the rate of its project", async () => {
    const { ada, chosen, id } = await userWithBookableSession();
    await addProjectRate(database, ada, chosen.projectId, { hourlyRate: { amount: 12000, currency: "EUR" }, startsOn: "2026-12-20" });

    const booked = await bookAgentSession(database, ada, { ...day, id });

    expect(booked).toMatchObject({
      date: "2026-12-22",
      durationMinutes: 45,
      startsAt: "2026-12-22T08:00:00.000Z",
      note: null,
      person: { id: ada.userId },
      project: { id: chosen.projectId },
      task: { id: chosen.taskId },
      hourlyRate: { amount: 12000, currency: "EUR" },
      source: "agent",
      sourceApp: null,
    });
    expect(await hoursOf(ada)).toEqual([booked]);
  });

  it("takes another project, task, times and note", async () => {
    const { ada, id } = await userWithBookableSession();
    const other = await projectWithTask(database, ada);

    expect(await bookAgentSession(database, ada, { ...day, id, projectId: other.projectId, taskId: null, start: "09:10", end: "09:30", note: " Login " })).toMatchObject({
      durationMinutes: 20,
      startsAt: "2026-12-22T08:10:00.000Z",
      project: { id: other.projectId },
      task: null,
      note: "Login",
      source: "agent",
    });
  });

  it("takes other times past midnight when the session itself worked past midnight", async () => {
    const { ada, chosen, id } = await userWithSession(["23:52:00", "2026-12-23T00:18:00"]);
    const changed = { start: "23:45", end: "00:20" };

    expect(await proposeHourOfAgentSession(database, ada, { ...day, id, ...changed })).toMatchObject({ ...changed, minutes: 35 });
    expect(await bookAgentSession(database, ada, { ...day, id, ...chosen, ...changed })).toMatchObject({
      date: day.date,
      durationMinutes: 35,
      startsAt: "2026-12-22T22:45:00.000Z",
    });
  });

  it("puts times after midnight on the next day when the session worked until then, and refuses an end before the start", async () => {
    const { ada, chosen, id } = await userWithSession(["23:52:00", "2026-12-23T00:18:00"]);
    const book = (changed: object) => bookAgentSession(database, ada, { ...day, id, ...chosen, ...changed });

    expect(await invalidFieldsOf(book({ start: "23:50", end: "23:40" }))).toEqual({ end: "The end must be later than the start." });
    expect(await book({ start: "00:05", end: "00:20" })).toMatchObject({ date: "2026-12-23", durationMinutes: 15, startsAt: "2026-12-22T23:05:00.000Z" });
  });

  it("books the proposed times as proposed in the hour that the clock repeats", async () => {
    const ada = await user();
    const { report } = await reportingMachine(database, ada);
    const chosen = await projectWithTask(database, ada);
    await report("prompt", "2026-10-25T01:50:00");
    await report("stop", "2026-10-25T02:10:00");
    const october = { ...day, date: "2026-10-25" };
    const { id } = await sessionOf(ada, october);

    const { start, end } = await proposeHourOfAgentSession(database, ada, { ...october, id });

    expect({ start, end }).toEqual({ start: "02:50", end: "02:10" });
    expect(await bookAgentSession(database, ada, { ...october, id, ...chosen, start, end })).toMatchObject({ durationMinutes: 20, startsAt: "2026-10-25T00:50:00.000Z" });
  });

  it("keeps the times given when the session worked on after they were proposed", async () => {
    const { ada, report, id } = await userWithBookableSession();
    const { start, end } = await proposeHourOfAgentSession(database, ada, { ...day, id });
    await report("prompt", "11:00:00");
    await report("stop", "11:30:00");

    expect(await bookAgentSession(database, ada, { ...day, id, start, end })).toMatchObject({ durationMinutes: 45 });
  });

  it("keeps the proposed project when only the task is left out", async () => {
    const { ada, chosen, id } = await userWithBookableSession();

    expect(await bookAgentSession(database, ada, { ...day, id, taskId: null })).toMatchObject({ project: { id: chosen.projectId }, task: null });
  });

  it("asks for a project when its place has none, and refuses one of another workspace and times that are no times", async () => {
    const { ada, id } = await userWithSession(["09:00:00", "09:30:00"]);
    const ofStranger = await projectWithTask(database, await user());
    const book = (change: object) => bookAgentSession(database, ada, { ...day, id, ...change });

    expect(await invalidFieldsOf(book({}))).toEqual({ projectId: "A time entry needs a project." });
    expect(await invalidFieldsOf(book({ projectId: ofStranger.projectId }))).toEqual({ projectId: "A time entry needs a project." });
    expect(await invalidFieldsOf(book({ start: "10:00", end: "09:00" }))).toEqual({ end: "The end must be later than the start." });
    expect((await sessionOf(ada)).booking).toBeNull();
    expect(await hoursOf(ada)).toEqual([]);
  });

  it("is allowed when the time overlaps an hour of the user", async () => {
    const { ada, chosen, id } = await userWithBookableSession();
    await hourWithTimes(database, ada, { projectId: chosen.projectId, startsAt: "2026-12-22T08:00:00Z", endsAt: "2026-12-22T09:00:00Z" });

    await bookAgentSession(database, ada, { ...day, id });

    expect(await hoursOf(ada)).toHaveLength(2);
  });

  it("shows the hour with the session, which cannot be booked again until that hour is deleted", async () => {
    const { ada, id } = await userWithBookableSession();
    expect((await sessionOf(ada)).booking).toBeNull();

    const booked = await bookAgentSession(database, ada, { ...day, id });

    expect((await sessionOf(ada)).booking).toEqual({ timeEntry: booked });
    await expect(bookAgentSession(database, ada, { ...day, id })).rejects.toThrow(AgentSessionAlreadyBooked);
    await expect(proposeHourOfAgentSession(database, ada, { ...day, id })).rejects.toThrow(AgentSessionAlreadyBooked);

    await deleteTimeEntry(database, ada, booked.id);

    expect((await sessionOf(ada)).booking).toBeNull();
    await bookAgentSession(database, ada, { ...day, id });
    expect(await hoursOf(ada)).toHaveLength(1);
  });

  it("happens once when it is asked twice at the same time", async () => {
    const { ada, id } = await userWithBookableSession();

    const attempts = await Promise.allSettled([bookAgentSession(database, ada, { ...day, id }), bookAgentSession(database, ada, { ...day, id })]);

    expect(attempts.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(attempts.find(({ status }) => status === "rejected")).toMatchObject({ reason: expect.any(AgentSessionAlreadyBooked) });
    expect(await hoursOf(ada)).toHaveLength(1);
  });

  it("leaves the other days and the agent time as they were", async () => {
    const { ada, id } = await userWithSession(["2026-12-21T09:00:00", "2026-12-21T09:30:00"], ["09:00:00", "09:30:00"]);
    const { projectId } = await projectWithTask(database, ada);
    const before = await listAgentSessions(database, ada, day);

    const booked = await bookAgentSession(database, ada, { ...day, id, projectId });

    const [today, yesterday] = await listAgentSessions(database, ada, day);
    expect(yesterday).toEqual(before[1]);
    expect(today).toEqual({ ...before[0], sessions: [{ ...before[0]!.sessions[0], booking: { timeEntry: booked } }] });
    await bookAgentSession(database, ada, { ...day, id, projectId, date: "2026-12-21" });
    expect(await hoursOf(ada)).toHaveLength(2);
  });

  it("adds an hour that can no longer be deleted once it is on an invoice, so the session stays booked", async () => {
    const { ada, id } = await userWithBookableSession();
    const { id: hourId, project } = await bookAgentSession(database, ada, { ...day, id });
    await createDraftInvoice(database, ada, { clientId: project.client.id, from: "2026-12-01", to: "2026-12-31" });

    await expect(deleteTimeEntry(database, ada, hourId)).rejects.toThrow(TimeEntryOnInvoice);
    expect((await sessionOf(ada)).booking).toMatchObject({ timeEntry: { id: hourId, onInvoice: true } });
  });

  it("counts in every workspace of the user, and the hour is shown only in its own", async () => {
    const { actor, sessionCookies } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
    const elsewhere = await identity.createWorkspace(sessionHeaders(sessionCookies), { name: "Side business" });
    const { report } = await reportingMachine(database, actor);
    await report("prompt", "09:00:00");
    await report("stop", "09:30:00");
    const { id } = await sessionOf(actor);
    const booked = await bookAgentSession(database, actor, { ...day, id, ...(await projectWithTask(database, actor)) });
    const bookElsewhere = async () => bookAgentSession(database, elsewhere, { ...day, id, ...(await projectWithTask(database, elsewhere)) });

    expect((await sessionOf(elsewhere)).booking).toEqual({ timeEntry: null });
    await expect(bookElsewhere()).rejects.toThrow(AgentSessionAlreadyBooked);

    await deleteTimeEntry(database, actor, booked.id);
    await bookElsewhere();
    expect((await sessionOf(actor)).booking).toEqual({ timeEntry: null });

    await deleteAgentSession(database, actor, id);
    await report("prompt", "11:00:00");
    expect((await sessionOf(actor)).booking).toBeNull();
    expect(await hoursOf(elsewhere)).toHaveLength(1);
  });

  it("can be undone by an owner who deletes the hour, and is refused to anyone but the user", async () => {
    const owner = await user();
    const member = await colleagueOf(database, identity, owner);
    const { report } = await reportingMachine(database, member);
    await report("prompt", "09:00:00");
    await report("stop", "09:30:00");
    const { projectId } = await projectWithTask(database, owner);
    const { id } = await sessionOf(member);

    await expect(proposeHourOfAgentSession(database, owner, { ...day, id })).rejects.toThrow(AgentSessionNotFound);
    await expect(bookAgentSession(database, owner, { ...day, id, projectId })).rejects.toThrow(AgentSessionNotFound);
    const booked = await bookAgentSession(database, member, { ...day, id, projectId });
    expect(booked).not.toHaveProperty("hourlyRate");
    expect((await sessionOf(member)).booking).toEqual({ timeEntry: booked });

    await deleteTimeEntry(database, owner, booked.id);
    expect((await sessionOf(member)).booking).toBeNull();
  });
});
