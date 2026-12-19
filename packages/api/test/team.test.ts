import { describe, expect, it } from "vitest";
import { cookieFrom, email, expectInvalidInput, get, invite, joined, password, post, send, signUp, tokenSentTo, uniqueEmail } from "./api";

const gent = {
  companyName: "Gent Studio BV",
  defaultVatRate: "21",
  taxName: "VAT",
  paymentTermDays: 30,
  invoiceEmailAddress: "office@gentstudio.example",
};

async function owner() {
  const signedUp = await signUp();
  expect((await send("PUT", "/v1/workspace/settings", gent, signedUp.cookie)).status).toBe(200);
  return signedUp;
}

describe("POST /v1/team/invitations", () => {
  it("invites a colleague by email with a link to the app", async () => {
    const { cookie } = await owner();
    const address = uniqueEmail();

    const response = await invite(cookie, address, "member");

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ id: expect.any(String), email: address, role: "member", expiresAt: expect.any(String) });
    const sent = email.sentEmails().find(({ to }) => to.includes(address));
    expect(sent).toMatchObject({ subject: "Join Gent Studio BV on Huygen", replyTo: "office@gentstudio.example" });
    expect(tokenSentTo(address)).toBeTruthy();
  });

  it("refuses an admin who invites an admin, and a member who invites anyone, with the use case's message", async () => {
    const { cookie } = await owner();
    const admin = await joined(cookie, "admin");
    const member = await joined(cookie, "member");

    const byAdmin = await invite(admin.cookie, uniqueEmail(), "admin");
    const byMember = await invite(member.cookie, uniqueEmail(), "member");

    expect(byAdmin.status).toBe(403);
    expect(await byAdmin.json()).toEqual({ error: "Only the owner of the workspace invites admins." });
    expect(byMember.status).toBe(403);
    expect((await invite(admin.cookie, uniqueEmail(), "member")).status).toBe(201);
  });

  it("refuses an existing member and an address with an open invitation", async () => {
    const { cookie, email: ownAddress } = await owner();
    const address = uniqueEmail();
    await invite(cookie, address, "member");

    await expectInvalidInput(await invite(cookie, ownAddress, "member"), { email: "This person is already a member of the workspace." });
    await expectInvalidInput(await invite(cookie, address, "member"), {
      email: "This email address already has an open invitation. Revoke it to send a new one.",
    });
    await expectInvalidInput(await invite(cookie, address, "owner" as "admin"), { role: "Choose admin or member." });
  });
});

describe("GET /v1/invitations/{token} and POST /v1/invitations/{token}/sign-up", () => {
  it("show the invitation to a visitor and sign them up into the workspace only", async () => {
    const { cookie, session: ownerSession } = await owner();
    const address = uniqueEmail();
    await invite(cookie, address, "member");
    const token = tokenSentTo(address);

    const shown = await get(`/v1/invitations/${token}`);
    expect(shown.status).toBe(200);
    expect(await shown.json()).toEqual({ email: address, role: "member", workspaceName: "Gent Studio BV" });

    const signedUp = await post(`/v1/invitations/${token}/sign-up`, { name: "Grace Hopper", email: address, password });
    expect(signedUp.status).toBe(201);
    const session = await signedUp.json();
    expect(session).toEqual({ user: { id: expect.any(String), email: address }, workspaceId: ownerSession.workspaceId, role: "member" });
    expect(await (await get("/v1/session", { cookie: cookieFrom(signedUp) })).json()).toEqual(session);
  });

  it("refuses another email address, a used link and an unknown link with a clear message", async () => {
    const { cookie } = await owner();
    const address = uniqueEmail();
    await invite(cookie, address, "member");
    const token = tokenSentTo(address);

    await expectInvalidInput(await post(`/v1/invitations/${token}/sign-up`, { name: "Grace Hopper", email: uniqueEmail(), password }), {
      email: "This invitation is for another email address. Sign up with the address it was sent to.",
    });
    await post(`/v1/invitations/${token}/sign-up`, { name: "Grace Hopper", email: address, password });
    const used = await get(`/v1/invitations/${token}`);
    expect(used.status).toBe(410);
    expect(await used.json()).toEqual({ error: "This invitation has already been used." });
    const unknown = await get("/v1/invitations/made-up");
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toEqual({ error: "This invitation link is not valid. Ask for a new invitation." });
  });
});

describe("GET /v1/team and DELETE /v1/team/invitations/{id}", () => {
  it("list the members and open invitations, and revoke an invitation", async () => {
    const { cookie, email: ownerAddress, session } = await owner();
    const member = await joined(cookie, "member");
    const address = uniqueEmail();
    const { id } = (await (await invite(cookie, address, "admin")).json()) as { id: string };

    const team = await get("/v1/team", { cookie });
    expect(team.status).toBe(200);
    expect(await team.json()).toEqual({
      members: [
        { id: expect.any(String), userId: session.user.id, name: "Ada Lovelace", displayName: "Ada Lovelace", email: ownerAddress, role: "owner", hourlyRate: null, rates: [] },
        { id: expect.any(String), userId: member.session.user.id, name: "Grace Hopper", displayName: "Grace Hopper", email: member.email, role: "member", hourlyRate: null, rates: [] },
      ],
      invitations: [{ id, email: address, role: "admin", expiresAt: expect.any(String) }],
    });

    expect((await send("DELETE", `/v1/team/invitations/${id}`, undefined, cookie)).status).toBe(204);
    expect(((await (await get("/v1/team", { cookie })).json()) as { invitations: unknown[] }).invitations).toEqual([]);
    expect((await get(`/v1/invitations/${tokenSentTo(address)}`)).status).toBe(410);
    expect((await send("DELETE", `/v1/team/invitations/${id}`, undefined, cookie)).status).toBe(404);
  });

  it("refuse a member", async () => {
    const { cookie } = await owner();
    const member = await joined(cookie, "member");

    expect((await get("/v1/team", { cookie: member.cookie })).status).toBe(403);
  });
});

describe("POST /v1/team/members/{userId}/rates", () => {
  it("gives a member a default rate from a start date, shown on the team", async () => {
    const { cookie } = await owner();
    const member = await joined(cookie, "member");
    const rate = { hourlyRate: { amount: 12000, currency: "EUR" }, startsOn: "2026-01-01" };

    const added = await post(`/v1/team/members/${member.session.user.id}/rates`, rate, cookie);

    expect(added.status).toBe(201);
    expect(await added.json()).toEqual({ userId: member.session.user.id, hourlyRate: rate.hourlyRate, rates: [rate] });
    const { members } = (await (await get("/v1/team", { cookie })).json()) as { members: { userId: string }[] };
    expect(members.find(({ userId }) => userId === member.session.user.id)).toMatchObject({ hourlyRate: rate.hourlyRate, rates: [rate] });
  });

  it("refuses a member, someone outside the workspace and a rate in another currency", async () => {
    const { cookie, session } = await owner();
    const member = await joined(cookie, "member");
    const outsider = await signUp();
    const rate = { hourlyRate: { amount: 12000, currency: "EUR" } };

    expect((await post(`/v1/team/members/${session.user.id}/rates`, rate, member.cookie)).status).toBe(403);
    expect((await post(`/v1/team/members/${outsider.session.user.id}/rates`, rate, cookie)).status).toBe(404);
    await expectInvalidInput(
      await post(`/v1/team/members/${member.session.user.id}/rates`, { hourlyRate: { amount: 12000, currency: "USD" } }, cookie),
      { hourlyRate: "A default rate is in the workspace's default currency, EUR." },
    );
  });
});

describe("GET and PUT /v1/profile", () => {
  it("show and change the name of the signed in user", async () => {
    const { cookie, email: address } = await signUp();

    const changed = await send("PUT", "/v1/profile", { name: "Ada Lovelace" }, cookie);

    expect(changed.status).toBe(200);
    expect(await changed.json()).toEqual({ name: "Ada Lovelace", email: address, agreedToTermsAt: null });
    expect(await (await get("/v1/profile", { cookie })).json()).toEqual({ name: "Ada Lovelace", email: address, agreedToTermsAt: null });
    await expectInvalidInput(await send("PUT", "/v1/profile", { name: "" }, cookie), { name: "Enter your name." });
  });
});

describe("DELETE /v1/team/members/{userId} and POST /v1/team/leave", () => {
  it("remove a member, whose next request is refused, and let an admin leave", async () => {
    const { cookie } = await owner();
    const member = await joined(cookie, "member");
    const admin = await joined(cookie, "admin");

    expect((await send("DELETE", `/v1/team/members/${member.session.user.id}`, undefined, cookie)).status).toBe(204);
    expect(await (await get("/v1/session", { cookie: member.cookie })).json()).toMatchObject({ workspaceId: null, role: null });
    expect((await post("/v1/team/leave", undefined, admin.cookie)).status).toBe(204);
    expect((await get("/v1/time-entries", { cookie: admin.cookie })).status).toBe(403);
    expect(((await (await get("/v1/team", { cookie })).json()) as { members: unknown[] }).members).toHaveLength(1);
    expect((await send("DELETE", `/v1/team/members/${member.session.user.id}`, undefined, cookie)).status).toBe(404);
  });

  it("let a removed person join again through a new invitation, with the new role", async () => {
    const { cookie } = await owner();
    const member = await joined(cookie, "member");
    expect((await send("DELETE", `/v1/team/members/${member.session.user.id}`, undefined, cookie)).status).toBe(204);

    expect((await invite(cookie, member.email, "admin")).status).toBe(201);
    const token = email
      .sentEmails()
      .filter(({ to }) => to.includes(member.email))
      .at(-1)!
      .text.match(/http:\/\/localhost\/invitations\/([\w-]+)/)![1];
    const rejoined = await post(`/v1/invitations/${token}/sign-in`, { email: member.email, password });

    expect(rejoined.status).toBe(200);
    expect(await (await get("/v1/session", { cookie: cookieFrom(rejoined) })).json()).toMatchObject({ role: "admin" });
    const { members } = (await (await get("/v1/team", { cookie })).json()) as { members: { userId: string; role: string }[] };
    expect(members).toContainEqual(expect.objectContaining({ userId: member.session.user.id, role: "admin" }));
  });

  it("refuse an admin who removes an admin, and the owner who leaves, with the use case's message", async () => {
    const { cookie } = await owner();
    const admin = await joined(cookie, "admin");
    const otherAdmin = await joined(cookie, "admin");

    const removing = await send("DELETE", `/v1/team/members/${otherAdmin.session.user.id}`, undefined, admin.cookie);
    expect(removing.status).toBe(403);
    expect(await removing.json()).toEqual({ error: "Only the owner removes admins." });
    const leaving = await post("/v1/team/leave", undefined, cookie);
    expect(leaving.status).toBe(403);
    expect(await leaving.json()).toEqual({ error: "The owner cannot leave. Hand the ownership to an admin first." });
  });
});

describe("PUT /v1/team/members/{userId}/role and POST /v1/team/ownership", () => {
  it("let the owner change a role and hand the ownership to an admin", async () => {
    const { cookie, session } = await owner();
    const member = await joined(cookie, "member");

    expect((await send("PUT", `/v1/team/members/${member.session.user.id}/role`, { role: "admin" }, cookie)).status).toBe(204);
    expect((await post("/v1/team/ownership", { userId: member.session.user.id }, cookie)).status).toBe(204);

    expect(await (await get("/v1/session", { cookie: member.cookie })).json()).toMatchObject({ role: "owner" });
    expect(await (await get("/v1/session", { cookie })).json()).toMatchObject({ role: "admin" });
    const changing = await send("PUT", `/v1/team/members/${session.user.id}/role`, { role: "member" }, cookie);
    expect(changing.status).toBe(403);
    expect(await changing.json()).toEqual({ error: "Only the owner changes roles." });
  });

  it("refuse handing the ownership to a member", async () => {
    const { cookie } = await owner();
    const member = await joined(cookie, "member");

    const response = await post("/v1/team/ownership", { userId: member.session.user.id }, cookie);

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Hand the ownership to an admin. Make this member an admin first." });
  });
});
