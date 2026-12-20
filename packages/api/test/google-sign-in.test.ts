import { fakeGoogle, fakeGoogleKeys, googleProfile } from "@huygen/domain/fake-sign-in-providers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApi } from "../src/index";
import { api, cookieFrom, password, sharedDatabaseOptions, uniqueEmail } from "./api";

const baseUrl = "http://localhost";
const googleApi = createApi({ ...sharedDatabaseOptions, baseUrl, google: fakeGoogleKeys, signUpAttemptsPerHour: 2 });

let google: ReturnType<typeof fakeGoogle>;
beforeEach(() => {
  google = fakeGoogle();
});
afterEach(() => google.restore());

function postTo(through: typeof api, path: string, body: unknown, headers: Record<string, string> = {}) {
  return through.request(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
}

async function redirectFrom(response: Response) {
  expect(response.status).toBe(200);
  const { redirectTo } = (await response.json()) as { redirectTo: string };
  return { redirectTo, sessionCookies: response.headers.getSetCookie() };
}

function backFromGoogle(request: Request) {
  return googleApi.request(request);
}

async function signedUpWithGoogle(profile = googleProfile()) {
  const redirect = await redirectFrom(await postTo(googleApi, "/v1/sign-up/google", {}));
  const { location, sessionCookies } = await google.approve(backFromGoogle, redirect, profile);
  return { location, cookie: sessionCookies.map((cookie) => cookie.split(";")[0]).join("; ") };
}

describe("signing in with Google over the API", () => {
  it("tells which sign in providers are on", async () => {
    expect(await (await api.request("/v1/sign-in/providers")).json()).toEqual({ providers: [] });
    expect(await (await googleApi.request("/v1/sign-in/providers")).json()).toEqual({ providers: ["google"] });
  });

  it("refuses to start a Google sign in without the keys", async () => {
    const response = await postTo(api, "/v1/sign-in/google", {});

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Signing in with Google is not set up on this server." });
    expect((await postTo(api, "/v1/sign-up/google", {})).status).toBe(404);
  });

  it("signs up, comes back from Google signed in and shows the session", async () => {
    const profile = googleProfile();

    const { location, cookie } = await signedUpWithGoogle(profile);

    expect(location).toBe("/time");
    const session = await googleApi.request("/v1/session", { headers: { cookie } });
    expect(await session.json()).toMatchObject({ user: { email: profile.email }, role: "owner" });
  });

  it("applies the sign up limit to signing up with Google", async () => {
    const from = { "x-forwarded-for": "203.0.113.80" };
    for (let attempt = 1; attempt <= 2; attempt++) expect((await postTo(googleApi, "/v1/sign-up/google", {}, from)).status).toBe(200);

    expect((await postTo(googleApi, "/v1/sign-up/google", {}, from)).status).toBe(429);
    expect((await postTo(googleApi, "/v1/sign-in/google", {}, from)).status).toBe(200);
  });

  it("refuses to start accepting an invitation that is not valid", async () => {
    const refused = await postTo(googleApi, "/v1/invitations/not-a-token/google", {});

    expect(refused.status).toBe(404);
  });
});

describe("the sign in methods of the profile over the API", () => {
  it("lists the methods and refuses to unlink the only one", async () => {
    const { cookie } = await signedUpWithGoogle();

    const methods = await googleApi.request("/v1/profile/sign-in-methods", { headers: { cookie } });
    expect(await methods.json()).toEqual({ methods: ["google"], providers: ["google"] });
    const unlink = await googleApi.request("/v1/profile/sign-in-methods/google", { method: "DELETE", headers: { cookie } });
    expect(unlink.status).toBe(409);
    expect(await unlink.json()).toEqual({
      error: "Google is the only way you sign in. Set a password through the password reset first, then unlink Google.",
    });
  });

  it("starts linking Google and unlinks it while a password remains", async () => {
    const email = uniqueEmail();
    const signUp = await postTo(googleApi, "/v1/sign-up", { name: "Ada Lovelace", email, password });
    const cookie = cookieFrom(signUp);

    const redirect = await redirectFrom(await postTo(googleApi, "/v1/profile/sign-in-methods/google", {}, { cookie }));
    const { location } = await google.approve(backFromGoogle, redirect, googleProfile(email));

    expect(location).toBe("/profile");
    expect(await (await googleApi.request("/v1/profile/sign-in-methods", { headers: { cookie } })).json()).toMatchObject({
      methods: ["password", "google"],
    });
    expect((await googleApi.request("/v1/profile/sign-in-methods/google", { method: "DELETE", headers: { cookie } })).status).toBe(204);
  });
});
