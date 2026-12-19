import { randomUUID } from "node:crypto";
import { vi } from "vitest";

export interface ProviderProfile {
  sub: string;
  email: string;
  name: string;
  emailVerified?: boolean;
}

export interface ProviderRedirect {
  redirectTo: string;
  sessionCookies: string[];
}

interface FakeProvider {
  tokenEndpoint: string;
  scope: string;
  claims: (profile: ProviderProfile) => Record<string, unknown>;
}

export const fakeGoogleKeys = { clientId: "fake-google-client-id.apps.googleusercontent.com", clientSecret: "fake-google-client-secret" };

export const fakeMicrosoftKeys = { clientId: "00000000-0000-4000-8000-00000000f4ce", clientSecret: "fake-microsoft-client-secret" };

const personalAccountsTenant = "9188040d-6c67-4c5b-b112-36a304b66dad";

const google: FakeProvider = {
  tokenEndpoint: "https://oauth2.googleapis.com/token",
  scope: "openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile",
  claims: (profile) => ({
    iss: "https://accounts.google.com",
    aud: fakeGoogleKeys.clientId,
    sub: profile.sub,
    email: profile.email,
    email_verified: profile.emailVerified ?? true,
    name: profile.name,
    picture: "https://lh3.googleusercontent.com/a/fake",
  }),
};

const microsoft: FakeProvider = {
  tokenEndpoint: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
  scope: "openid profile email",
  claims: (profile) => ({
    ver: "2.0",
    iss: `https://login.microsoftonline.com/${personalAccountsTenant}/v2.0`,
    aud: fakeMicrosoftKeys.clientId,
    tid: personalAccountsTenant,
    oid: profile.sub,
    sub: `pairwise-${profile.sub}`,
    email: profile.email,
    name: profile.name,
    preferred_username: profile.email,
  }),
};

function base64Url(value: object) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function unsignedIdToken(provider: FakeProvider, profile: ProviderProfile) {
  const now = Math.floor(Date.now() / 1000);
  return `${base64Url({ alg: "RS256", kid: "fake", typ: "JWT" })}.${base64Url({ ...provider.claims(profile), iat: now, exp: now + 3600 })}.signature`;
}

function cookieHeader(cookies: string[]) {
  return cookies.map((cookie) => cookie.split(";")[0]).join("; ");
}

export function googleProfile(email = `${randomUUID()}@gmail.com`, name = "Ada Lovelace"): ProviderProfile {
  return { sub: randomUUID().replaceAll("-", ""), email, name };
}

export function microsoftProfile(email = `${randomUUID()}@outlook.com`, name = "Ada Lovelace"): ProviderProfile {
  return { sub: randomUUID(), email, name };
}

function fakeProvider(provider: FakeProvider) {
  const approved = new Map<string, ProviderProfile>();
  let waiting: { count: number; release: () => void; held: Promise<void> } | undefined;
  const realFetch = globalThis.fetch;

  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url !== provider.tokenEndpoint) return realFetch(input, init);
    const body = new URLSearchParams(String(init?.body));
    const profile = approved.get(body.get("code") ?? "");
    if (!profile) return Response.json({ error: "invalid_grant" }, { status: 400 });
    approved.delete(body.get("code")!);
    if (waiting) {
      waiting.count -= 1;
      if (waiting.count === 0) waiting.release();
      await waiting.held;
    }
    return Response.json({
      access_token: `access-${randomUUID()}`,
      expires_in: 3599,
      scope: provider.scope,
      token_type: "Bearer",
      id_token: unsignedIdToken(provider, profile),
    });
  });

  return {
    restore: () => spy.mockRestore(),
    answerTogether(count: number) {
      let release = () => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      waiting = { count, release, held };
    },
    async approve(handleCallback: (request: Request) => Response | Promise<Response>, redirect: ProviderRedirect, profile: ProviderProfile) {
      const authorization = new URL(redirect.redirectTo);
      const code = `code-${randomUUID()}`;
      approved.set(code, profile);
      const callback = new URL(authorization.searchParams.get("redirect_uri")!);
      callback.search = new URLSearchParams({ code, state: authorization.searchParams.get("state")! }).toString();
      const response = await handleCallback(new Request(callback, { headers: { cookie: cookieHeader(redirect.sessionCookies) } }));
      return { location: response.headers.get("location") ?? "", sessionCookies: response.headers.getSetCookie() };
    },
  };
}

export function fakeGoogle() {
  return fakeProvider(google);
}

export function fakeMicrosoft() {
  return fakeProvider(microsoft);
}
