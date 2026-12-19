import { fakeGoogleKeys, fakeMicrosoft, fakeMicrosoftKeys, microsoftProfile } from "@huygen/domain/fake-sign-in-providers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApi } from "../src/index";
import { api, cookieFrom, password, sharedDatabaseOptions, uniqueEmail } from "./api";

const baseUrl = "http://localhost";
const bothApi = createApi({ ...sharedDatabaseOptions, baseUrl, google: fakeGoogleKeys, microsoft: fakeMicrosoftKeys });

let microsoft: ReturnType<typeof fakeMicrosoft>;
beforeEach(() => {
  microsoft = fakeMicrosoft();
});
afterEach(() => microsoft.restore());

function postTo(through: typeof api, path: string, body: unknown, headers: Record<string, string> = {}) {
  return through.request(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
}

async function redirectFrom(response: Response) {
  expect(response.status).toBe(200);
  const { redirectTo } = (await response.json()) as { redirectTo: string };
  return { redirectTo, sessionCookies: response.headers.getSetCookie() };
}

function backFromMicrosoft(request: Request) {
  return bothApi.request(request);
}

async function startSignIn() {
  return redirectFrom(await postTo(bothApi, "/v1/sign-in/microsoft", {}));
}

describe("signing in with Microsoft over the API", () => {
  it("is on next to Google with its keys, and refused without them", async () => {
    expect(await (await bothApi.request("/v1/sign-in/providers")).json()).toEqual({ providers: ["google", "microsoft"] });
    const refused = await postTo(api, "/v1/sign-in/microsoft", {});
    expect(refused.status).toBe(404);
    expect(await refused.json()).toEqual({ error: "Signing in with Microsoft is not set up on this server." });
  });

  it("refuses to sign in to an existing account by its address, and links Microsoft from the profile", async () => {
    const email = uniqueEmail();
    const cookie = cookieFrom(await postTo(bothApi, "/v1/sign-up", { name: "Ada Lovelace", email, password }));
    const profile = microsoftProfile(email);

    const refused = await microsoft.approve(backFromMicrosoft, await startSignIn(), profile);
    const back = new URL(refused.location, baseUrl);
    expect(back.pathname).toBe("/sign-in");
    expect(Object.fromEntries(back.searchParams)).toMatchObject({ provider: "microsoft", error: "account_not_linked" });

    const redirect = await redirectFrom(await postTo(bothApi, "/v1/profile/sign-in-methods/microsoft", {}, { cookie }));
    expect((await microsoft.approve(backFromMicrosoft, redirect, profile)).location).toBe("/profile");
    expect(await (await bothApi.request("/v1/profile/sign-in-methods", { headers: { cookie } })).json()).toEqual({
      methods: ["password", "microsoft"],
      providers: ["google", "microsoft"],
    });
    expect((await microsoft.approve(backFromMicrosoft, await startSignIn(), profile)).location).toBe("/time");
    expect((await bothApi.request("/v1/profile/sign-in-methods/microsoft", { method: "DELETE", headers: { cookie } })).status).toBe(204);
  });
});
