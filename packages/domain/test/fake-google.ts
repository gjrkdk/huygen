import { randomUUID } from "node:crypto";
import { vi } from "vitest";

export interface GoogleProfile {
  sub: string;
  email: string;
  name: string;
  emailVerified?: boolean;
}

export interface GoogleRedirect {
  redirectTo: string;
  sessionCookies: string[];
}

const tokenEndpoint = "https://oauth2.googleapis.com/token";

export const fakeGoogleKeys = { clientId: "fake-google-client-id.apps.googleusercontent.com", clientSecret: "fake-google-client-secret" };

function base64Url(value: object) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function unsignedIdToken(profile: GoogleProfile) {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: "https://accounts.google.com",
    aud: fakeGoogleKeys.clientId,
    sub: profile.sub,
    email: profile.email,
    email_verified: profile.emailVerified ?? true,
    name: profile.name,
    picture: "https://lh3.googleusercontent.com/a/fake",
    iat: now,
    exp: now + 3600,
  };
  return `${base64Url({ alg: "RS256", kid: "fake", typ: "JWT" })}.${base64Url(claims)}.signature`;
}

const signInScope = "openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile";

function grantedScopeOf(authorization: URL) {
  const asked = authorization.searchParams.get("scope")?.split(" ") ?? [];
  const calendar = asked.filter((scope) => scope.startsWith("https://www.googleapis.com/auth/calendar"));
  return calendar.length === 0 ? signInScope : ["openid", "https://www.googleapis.com/auth/userinfo.email", ...calendar].join(" ");
}

function cookieHeader(cookies: string[]) {
  return cookies.map((cookie) => cookie.split(";")[0]).join("; ");
}

export function googleProfile(email = `${randomUUID()}@gmail.com`, name = "Ada Lovelace"): GoogleProfile {
  return { sub: randomUUID().replaceAll("-", ""), email, name };
}

interface Approval {
  profile: GoogleProfile;
  scope: string;
  offline: boolean;
}

export function fakeGoogle() {
  const approved = new Map<string, Approval>();
  const refreshable = new Map<string, string>();
  const refreshed: string[] = [];
  let refreshesDown = false;
  let waiting: { count: number; release: () => void; held: Promise<void> } | undefined;
  const realFetch = globalThis.fetch;

  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url !== tokenEndpoint) return realFetch(input, init);
    const body = new URLSearchParams(String(init?.body));
    if (body.get("grant_type") === "refresh_token") {
      if (refreshesDown) return Response.json({ error: "internal_failure" }, { status: 503 });
      const scope = refreshable.get(body.get("refresh_token") ?? "");
      if (scope === undefined) return Response.json({ error: "invalid_grant", error_description: "Token has been expired or revoked." }, { status: 400 });
      const accessToken = `access-${randomUUID()}`;
      refreshed.push(accessToken);
      return Response.json({ access_token: accessToken, expires_in: 3599, scope, token_type: "Bearer" });
    }
    const approval = approved.get(body.get("code") ?? "");
    if (!approval) return Response.json({ error: "invalid_grant" }, { status: 400 });
    const { profile, scope, offline } = approval;
    approved.delete(body.get("code")!);
    if (waiting) {
      waiting.count -= 1;
      if (waiting.count === 0) waiting.release();
      await waiting.held;
    }
    const refreshToken = offline ? `refresh-${randomUUID()}` : undefined;
    if (refreshToken) refreshable.set(refreshToken, scope);
    return Response.json({
      access_token: `access-${randomUUID()}`,
      expires_in: 3599,
      scope,
      token_type: "Bearer",
      id_token: unsignedIdToken(profile),
      ...(refreshToken ? { refresh_token: refreshToken } : {}),
    });
  });

  return {
    restore: () => spy.mockRestore(),
    refreshed,
    takeRefreshesDown() {
      refreshesDown = true;
    },
    revokeEverything() {
      refreshable.clear();
    },
    answerTogether(count: number) {
      let release = () => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      waiting = { count, release, held };
    },
    async approve(handleCallback: (request: Request) => Response | Promise<Response>, redirect: GoogleRedirect, profile: GoogleProfile) {
      const authorization = new URL(redirect.redirectTo);
      const code = `code-${randomUUID()}`;
      approved.set(code, { profile, scope: grantedScopeOf(authorization), offline: authorization.searchParams.get("access_type") === "offline" });
      const callback = new URL(authorization.searchParams.get("redirect_uri")!);
      callback.search = new URLSearchParams({ code, state: authorization.searchParams.get("state")! }).toString();
      const response = await handleCallback(new Request(callback, { headers: { cookie: cookieHeader(redirect.sessionCookies) } }));
      return { location: response.headers.get("location") ?? "", sessionCookies: response.headers.getSetCookie() };
    },
  };
}
