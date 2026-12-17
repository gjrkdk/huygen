import { describe, expect, it } from "vitest";
import { cookieFrom, email, expectInvalidInput, get, invite, joined, password, post, send, signUp, uniqueEmail } from "./api";

const noWorkspace = "You are no longer in a workspace. Create a workspace of your own, or open an invitation link to join one.";

async function removedColleague() {
  const owner = await signUp();
  const colleague = await joined(owner.cookie, "member");
  expect((await send("DELETE", `/v1/team/members/${colleague.session.user.id}`, undefined, owner.cookie)).status).toBe(204);
  return colleague;
}

async function signedInWithoutWorkspace() {
  const colleague = await removedColleague();
  const response = await post("/v1/sign-in", { email: colleague.email, password });
  return { ...colleague, response, cookie: cookieFrom(response) };
}

function latestTokenTo(address: string) {
  return email
    .sentEmails()
    .filter(({ to }) => to.includes(address))
    .at(-1)!
    .text.match(/http:\/\/localhost\/invitations\/([\w-]+)/)![1]!;
}

describe("a person whose only membership ended", () => {
  it("signs in into a session without a workspace", async () => {
    const { session, response, cookie } = await signedInWithoutWorkspace();

    const withoutWorkspace = { user: session.user, workspaceId: null, role: null };
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(withoutWorkspace);
    expect(await (await get("/v1/session", { cookie })).json()).toEqual(withoutWorkspace);
  });

  it("is told by every other endpoint that they are no longer in a workspace", async () => {
    const { cookie } = await signedInWithoutWorkspace();

    for (const path of ["/v1/workspaces", "/v1/time-entries", "/v1/team"]) {
      const response = await get(path, { cookie });
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: noWorkspace });
    }
  });

  it("creates a workspace of their own and becomes its owner", async () => {
    const { session, cookie } = await signedInWithoutWorkspace();

    const created = await post("/v1/workspaces", { name: "Hopper Consulting" }, cookie);

    expect(created.status).toBe(201);
    expect(await created.json()).toEqual({ user: session.user, workspaceId: expect.any(String), role: "owner" });
    expect((await get("/v1/time-entries", { cookie })).status).toBe(200);
  });

  it("joins a workspace through an invitation link", async () => {
    const { email: address, cookie } = await signedInWithoutWorkspace();
    const other = await signUp();
    expect((await invite(other.cookie, address, "member")).status).toBe(201);

    const accepted = await post(`/v1/invitations/${latestTokenTo(address)}/accept`, undefined, cookie);

    expect(accepted.status).toBe(200);
    expect(await accepted.json()).toMatchObject({ workspaceId: other.session.workspaceId, role: "member" });
    expect((await get("/v1/time-entries", { cookie })).status).toBe(200);
  });

  it("signs out", async () => {
    const { cookie } = await signedInWithoutWorkspace();

    expect((await post("/v1/sign-out", undefined, cookie)).status).toBe(204);
    expect((await get("/v1/session", { cookie })).status).toBe(401);
  });
});

describe("a visitor", () => {
  it("is still asked to sign in", async () => {
    for (const [method, path] of [
      ["GET", "/v1/session"],
      ["POST", "/v1/sign-out"],
      ["POST", "/v1/workspaces"],
      ["GET", "/v1/workspaces"],
    ] as const) {
      const response = await send(method, path, method === "GET" ? undefined : { name: "Side Project" });
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Sign in to continue." });
    }
  });
});

describe("POST /v1/sign-up", () => {
  it("asks for a name", async () => {
    await expectInvalidInput(await post("/v1/sign-up", { name: " ", email: uniqueEmail(), password }), { name: "Enter your name." });
  });

  it("shows the owner by that name on the team", async () => {
    const { cookie } = await signUp();

    const { members } = (await (await get("/v1/team", { cookie })).json()) as { members: { name: string; displayName: string }[] };

    expect(members).toEqual([expect.objectContaining({ name: "Ada Lovelace", displayName: "Ada Lovelace" })]);
  });
});
