import { describe, expect, it } from "vitest";
import { expectInvalidInput, get, joined, password, post, send, signUp } from "./api";

function named(companyName: string) {
  return { companyName, defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30, invoiceEmailAddress: "office@example.com" };
}

async function ownerOf(companyName: string) {
  const signedUp = await signUp();
  expect((await send("PUT", "/v1/workspace/settings", named(companyName), signedUp.cookie)).status).toBe(200);
  return signedUp;
}

describe("GET /v1/account/deletion", () => {
  it("lists the workspaces that go with the account and those that stop it", async () => {
    const alone = await ownerOf("Solo Studio");
    const withTeam = await ownerOf("Team Agency");
    await joined(withTeam.cookie, "member");

    expect(await (await get("/v1/account/deletion", { cookie: alone.cookie })).json()).toEqual({
      email: alone.email,
      deletedWorkspaces: [{ id: alone.session.workspaceId, name: "Solo Studio" }],
      blockingWorkspaces: [],
    });
    expect(await (await get("/v1/account/deletion", { cookie: withTeam.cookie })).json()).toEqual({
      email: withTeam.email,
      deletedWorkspaces: [],
      blockingWorkspaces: [{ id: withTeam.session.workspaceId, name: "Team Agency" }],
    });
  });
});

describe("DELETE /v1/account", () => {
  it("deletes the account, signs it out and ends its password", async () => {
    const owner = await ownerOf("Solo Studio");

    const deleted = await send("DELETE", "/v1/account", { email: owner.email }, owner.cookie);

    expect(deleted.status).toBe(204);
    expect(deleted.headers.getSetCookie().some((cookie) => /max-age=0/i.test(cookie))).toBe(true);
    expect((await get("/v1/session", { cookie: owner.cookie })).status).toBe(401);
    expect((await post("/v1/sign-in", { email: owner.email, password })).status).toBe(401);
  });

  it("deletes an account that is no longer in any workspace", async () => {
    const owner = await ownerOf("Solo Studio");
    expect((await send("DELETE", "/v1/workspace", { name: "Solo Studio" }, owner.cookie)).status).toBe(204);

    expect((await get("/v1/account/deletion", { cookie: owner.cookie })).status).toBe(200);
    expect((await send("DELETE", "/v1/account", { email: owner.email }, owner.cookie)).status).toBe(204);
  });

  it("refuses an email address that is not the account's", async () => {
    const owner = await ownerOf("Solo Studio");

    await expectInvalidInput(await send("DELETE", "/v1/account", { email: "someone@example.com" }, owner.cookie), {
      email: `Type your email address, ${owner.email}, to delete your account.`,
    });
    expect((await get("/v1/session", { cookie: owner.cookie })).status).toBe(200);
  });

  it("refuses while the account owns a workspace with other members", async () => {
    const owner = await ownerOf("Team Agency");
    await joined(owner.cookie, "member");

    const refused = await send("DELETE", "/v1/account", { email: owner.email }, owner.cookie);

    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({
      error: "You own Team Agency, which has other members. Hand the ownership to an admin or delete that workspace first.",
    });
  });

  it("asks to sign in first", async () => {
    expect((await send("DELETE", "/v1/account", { email: "someone@example.com" })).status).toBe(401);
  });
});
