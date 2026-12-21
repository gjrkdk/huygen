import { fakeGitHub, fakeGitHubKeys, fakeGoogleKeys, fakeMicrosoftKeys, gitHubProfile } from "@huygen/domain/fake-sign-in-providers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApi } from "../src/index";
import { api, cookieFrom, password, sharedDatabaseOptions, uniqueEmail } from "./api";

const baseUrl = "http://localhost";
const allApi = createApi({ ...sharedDatabaseOptions, baseUrl, google: fakeGoogleKeys, microsoft: fakeMicrosoftKeys, github: fakeGitHubKeys });

let github: ReturnType<typeof fakeGitHub>;
beforeEach(() => {
  github = fakeGitHub();
});
afterEach(() => github.restore());

function postTo(through: typeof api, path: string, body: unknown, headers: Record<string, string> = {}) {
  return through.request(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
}

async function redirectFrom(response: Response) {
  expect(response.status).toBe(200);
  const { redirectTo } = (await response.json()) as { redirectTo: string };
  return { redirectTo, sessionCookies: response.headers.getSetCookie() };
}

function backFromGitHub(request: Request) {
  return allApi.request(request);
}

async function startSignIn() {
  return redirectFrom(await postTo(allApi, "/v1/sign-in/github", {}));
}

describe("signing in with GitHub over the API", () => {
  it("is on next to Google and Microsoft with its keys, and refused without them", async () => {
    expect(await (await allApi.request("/v1/sign-in/providers")).json()).toEqual({ providers: ["google", "microsoft", "github"] });
    const refused = await postTo(api, "/v1/sign-in/github", {});
    expect(refused.status).toBe(404);
    expect(await refused.json()).toEqual({ error: "Signing in with GitHub is not set up on this server." });
  });

  it("refuses to sign in to an existing account by its address, and links GitHub of another address from the profile", async () => {
    const email = uniqueEmail();
    const cookie = cookieFrom(await postTo(allApi, "/v1/sign-up", { name: "Ada Lovelace", email, password }));

    const refused = await github.approve(backFromGitHub, await startSignIn(), gitHubProfile(email));
    const back = new URL(refused.location, baseUrl);
    expect(back.pathname).toBe("/sign-in");
    expect(Object.fromEntries(back.searchParams)).toMatchObject({ provider: "github", error: "account_not_linked" });

    const profile = gitHubProfile();
    const redirect = await redirectFrom(await postTo(allApi, "/v1/profile/sign-in-methods/github", {}, { cookie }));
    expect((await github.approve(backFromGitHub, redirect, profile)).location).toBe("/profile");
    expect(await (await allApi.request("/v1/profile/sign-in-methods", { headers: { cookie } })).json()).toEqual({
      methods: ["password", "github"],
      providers: ["google", "microsoft", "github"],
    });
    expect((await github.approve(backFromGitHub, await startSignIn(), profile)).location).toBe("/time");
    expect((await allApi.request("/v1/profile/sign-in-methods/github", { method: "DELETE", headers: { cookie } })).status).toBe(204);
  });

  it("applies the sign up limit to signing up with GitHub", async () => {
    const limited = createApi({ ...sharedDatabaseOptions, baseUrl, github: fakeGitHubKeys, signUpAttemptsPerHour: 2 });
    const from = { "x-forwarded-for": "203.0.113.81" };
    for (let attempt = 1; attempt <= 2; attempt++) expect((await postTo(limited, "/v1/sign-up/github", {}, from)).status).toBe(200);

    expect((await postTo(limited, "/v1/sign-up/github", {}, from)).status).toBe(429);
    expect((await postTo(limited, "/v1/sign-in/github", {}, from)).status).toBe(200);
  });

  it("offers no calendar of GitHub on the profile", async () => {
    const cookie = cookieFrom(await postTo(allApi, "/v1/sign-up", { name: "Ada Lovelace", email: uniqueEmail(), password }));

    const { calendars } = (await (await allApi.request("/v1/profile/calendars", { headers: { cookie } })).json()) as { calendars: { provider: string }[] };

    expect(calendars.map(({ provider }) => provider)).toEqual(["google", "microsoft"]);
  });
});
