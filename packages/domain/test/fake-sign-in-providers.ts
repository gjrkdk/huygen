import { randomUUID } from "node:crypto";

export interface ProviderProfile {
  sub: string;
  email: string;
  name: string;
  emailVerified?: boolean;
  otherVerifiedEmails?: string[];
  publicEmail?: boolean;
}

export interface ProviderRedirect {
  redirectTo: string;
  sessionCookies: string[];
}

interface FakeProvider {
  tokenEndpoint: string;
  scope: string;
  claims?: (profile: ProviderProfile) => Record<string, unknown>;
  userApi?: Record<string, (profile: ProviderProfile) => unknown>;
  calendarScopes: (asked: string[]) => string[];
  offline: (authorization: URL) => boolean;
  rotatesRefreshTokens: boolean;
  revokedGrant: Record<string, string>;
  tokenErrorStatus?: number;
  revocationEndpoint?: string;
  tokenDeletion?: { endpoint: string; authorization: string };
}

export const fakeGoogleKeys = { clientId: "fake-google-client-id.apps.googleusercontent.com", clientSecret: "fake-google-client-secret" };

export const fakeMicrosoftKeys = { clientId: "00000000-0000-4000-8000-00000000f4ce", clientSecret: "fake-microsoft-client-secret" };

export const fakeGitHubKeys = { clientId: "Iv23liFakeGitHubApp01", clientSecret: "fake-github-client-secret" };

export const fakeLinearKeys = { clientId: "fake-linear-client-id", clientSecret: "fake-linear-client-secret" };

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
  calendarScopes: (asked) => {
    const calendar = asked.filter((scope) => scope.startsWith("https://www.googleapis.com/auth/calendar"));
    return calendar.length === 0 ? [] : ["openid", "https://www.googleapis.com/auth/userinfo.email", ...calendar];
  },
  offline: (authorization) => authorization.searchParams.get("access_type") === "offline",
  rotatesRefreshTokens: false,
  revokedGrant: { error: "invalid_grant", error_description: "Token has been expired or revoked." },
  revocationEndpoint: "https://oauth2.googleapis.com/revoke",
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
  calendarScopes: (asked) => (asked.includes("Calendars.Read") ? ["openid", "email", "Calendars.Read"] : []),
  offline: (authorization) => authorization.searchParams.get("scope")?.split(" ").includes("offline_access") ?? false,
  rotatesRefreshTokens: true,
  revokedGrant: {
    error: "invalid_grant",
    error_description:
      "AADSTS70000: The provided value for the input parameter 'refresh_token' or 'assertion' is not valid. Trace ID: 4a1b7a64-0d12-4c41-9a9a-0d5c1b2a6f00",
    error_codes: "[70000]",
  },
};

function gitHubLoginOf(profile: ProviderProfile) {
  return profile.name.toLowerCase().replaceAll(" ", "-");
}

const github: FakeProvider = {
  tokenEndpoint: "https://github.com/login/oauth/access_token",
  scope: "",
  userApi: {
    "https://api.github.com/user": (profile) => ({
      id: Number(profile.sub),
      login: gitHubLoginOf(profile),
      name: profile.name,
      email: profile.publicEmail ? profile.email : null,
      avatar_url: `https://avatars.githubusercontent.com/u/${profile.sub}?v=4`,
    }),
    "https://api.github.com/user/emails": (profile) => [
      { email: profile.email, primary: true, verified: profile.emailVerified ?? true, visibility: "private" },
      ...(profile.otherVerifiedEmails ?? []).map((email) => ({ email, primary: false, verified: true, visibility: null })),
      { email: `${profile.sub}+${gitHubLoginOf(profile)}@users.noreply.github.com`, primary: false, verified: true, visibility: null },
    ],
  },
  calendarScopes: () => [],
  offline: () => true,
  rotatesRefreshTokens: true,
  revokedGrant: { error: "bad_refresh_token", error_description: "The refresh token passed is incorrect or expired." },
  tokenErrorStatus: 200,
  tokenDeletion: {
    endpoint: `https://api.github.com/applications/${fakeGitHubKeys.clientId}/token`,
    authorization: `Basic ${Buffer.from(`${fakeGitHubKeys.clientId}:${fakeGitHubKeys.clientSecret}`).toString("base64")}`,
  },
};

const linear: FakeProvider = {
  tokenEndpoint: "https://api.linear.app/oauth/token",
  scope: "read",
  userApi: {
    "https://api.linear.app/graphql": (profile) => ({ data: { viewer: { id: profile.sub, name: profile.name } } }),
  },
  calendarScopes: () => [],
  offline: () => true,
  rotatesRefreshTokens: true,
  revokedGrant: { error: "invalid_grant", error_description: "The refresh token is invalid" },
  revocationEndpoint: "https://api.linear.app/oauth/revoke",
};

function base64Url(value: object) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function unsignedIdToken(claims: NonNullable<FakeProvider["claims"]>, profile: ProviderProfile) {
  const now = Math.floor(Date.now() / 1000);
  return `${base64Url({ alg: "RS256", kid: "fake", typ: "JWT" })}.${base64Url({ ...claims(profile), iat: now, exp: now + 3600 })}.signature`;
}

function grantedScopeOf(provider: FakeProvider, authorization: URL) {
  const calendar = provider.calendarScopes(authorization.searchParams.get("scope")?.split(" ") ?? []);
  return calendar.length === 0 ? provider.scope : calendar.join(" ");
}

interface Approval {
  profile: ProviderProfile;
  scope: string;
  offline: boolean;
}

interface Grant {
  profile: ProviderProfile;
  tokens: Set<string>;
  revoked: boolean;
}

function cookieHeader(cookies: string[]) {
  return cookies.map((cookie) => cookie.split(";")[0]).join("; ");
}

export function googleProfile(email = `${randomUUID()}@gmail.com`, name = "Ada Lovelace"): ProviderProfile {
  return { sub: randomUUID().replaceAll("-", ""), email, name };
}

export function gitHubProfile(email = `${randomUUID()}@example.dev`, name = "Ada Lovelace"): ProviderProfile {
  return { sub: String(10_000_000 + Math.floor(Math.random() * 90_000_000)), email, name };
}

export function microsoftProfile(email = `${randomUUID()}@outlook.com`, name = "Ada Lovelace"): ProviderProfile {
  return { sub: randomUUID(), email, name };
}

export function linearProfile(email = `${randomUUID()}@example.dev`, name = "Ada Lovelace"): ProviderProfile {
  return { sub: randomUUID(), email, name };
}

function fakeProvider(provider: FakeProvider) {
  const approved = new Map<string, Approval>();
  const refreshable = new Map<string, string>();
  const refreshed: string[] = [];
  const refreshRequests: URLSearchParams[] = [];
  const grants: Grant[] = [];
  const revocationRequests: URLSearchParams[] = [];
  let refreshesDown = false;
  let revocationFailure: { status: number; answer: object } | undefined;
  let interactionRequired = false;
  let waiting: { count: number; release: () => void; held: Promise<void> } | undefined;
  const holders = new Map<string, ProviderProfile>();
  const failingUserApi = new Map<string, "unreachable" | number>();
  const realFetch = globalThis.fetch;

  const fakeFetch: typeof fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const userApi = provider.userApi?.[url];
    if (userApi) {
      const failure = failingUserApi.get(url);
      if (failure === "unreachable") throw new TypeError("fetch failed");
      if (failure) return Response.json({ message: "Server Error" }, { status: failure });
      const authorization = new Headers(input instanceof Request ? input.headers : init?.headers).get("authorization") ?? "";
      const holder = holders.get(authorization.replace(/^Bearer /i, ""));
      if (!holder) return Response.json({ message: "Bad credentials", status: "401" }, { status: 401 });
      return Response.json(userApi(holder));
    }
    if (provider.revocationEndpoint && url === provider.revocationEndpoint) {
      const body = new URLSearchParams(String(init?.body));
      revocationRequests.push(body);
      if (revocationFailure) return Response.json(revocationFailure.answer, { status: revocationFailure.status });
      const grant = grants.find(({ tokens, revoked }) => !revoked && tokens.has(body.get("token") ?? ""));
      if (!grant) return Response.json({ error: "invalid_token", error_description: "Token expired or revoked" }, { status: 400 });
      for (const ofTheUser of grants.filter(({ profile }) => profile.sub === grant.profile.sub)) {
        ofTheUser.revoked = true;
        for (const token of ofTheUser.tokens) refreshable.delete(token);
      }
      return new Response(null, { status: 200 });
    }
    if (provider.tokenDeletion && url === provider.tokenDeletion.endpoint && init?.method === "DELETE") {
      if (new Headers(init.headers).get("authorization") !== provider.tokenDeletion.authorization) {
        return Response.json({ message: "Bad credentials", status: "401" }, { status: 401 });
      }
      const body = new URLSearchParams(JSON.parse(String(init.body)) as Record<string, string>);
      revocationRequests.push(body);
      if (revocationFailure) return Response.json(revocationFailure.answer, { status: revocationFailure.status });
      const accessToken = body.get("access_token") ?? "";
      const grant = grants.find(({ tokens, revoked }) => !revoked && tokens.has(accessToken));
      if (!grant || !holders.delete(accessToken)) return Response.json({ message: "Not Found", status: "404" }, { status: 404 });
      grant.revoked = true;
      for (const token of grant.tokens) refreshable.delete(token);
      return new Response(null, { status: 204 });
    }
    if (url !== provider.tokenEndpoint) return realFetch(input, init);
    const body = new URLSearchParams(String(init?.body));
    if (body.get("grant_type") === "refresh_token") {
      refreshRequests.push(body);
      if (refreshesDown) return Response.json({ error: "internal_failure" }, { status: 503 });
      const used = body.get("refresh_token") ?? "";
      const scope = refreshable.get(used);
      if (interactionRequired) {
        return Response.json(
          {
            error: "interaction_required",
            error_description: "AADSTS50076: Due to a configuration change made by your administrator, you must use multi-factor authentication to access the resource.",
            error_codes: [50076],
          },
          { status: 400 },
        );
      }
      if (scope === undefined) return Response.json(provider.revokedGrant, { status: provider.tokenErrorStatus ?? 400 });
      const accessToken = `access-${randomUUID()}`;
      refreshed.push(accessToken);
      const grant = grants.find(({ tokens }) => tokens.has(used));
      grant?.tokens.add(accessToken);
      if (!provider.rotatesRefreshTokens) return Response.json({ access_token: accessToken, expires_in: 3599, scope, token_type: "Bearer" });
      const refreshToken = `refresh-${randomUUID()}`;
      if (grant) {
        for (const token of grant.tokens) holders.delete(token);
        grant.tokens.add(refreshToken);
        holders.set(accessToken, grant.profile);
      }
      refreshable.delete(used);
      refreshable.set(refreshToken, scope);
      return Response.json({ access_token: accessToken, refresh_token: refreshToken, expires_in: 3599, scope, token_type: "Bearer" });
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
    const accessToken = `access-${randomUUID()}`;
    holders.set(accessToken, profile);
    grants.push({ profile, tokens: new Set([accessToken, ...(refreshToken ? [refreshToken] : [])]), revoked: false });
    return Response.json({
      access_token: accessToken,
      expires_in: 3599,
      scope,
      token_type: "Bearer",
      ...(provider.claims ? { id_token: unsignedIdToken(provider.claims, profile) } : {}),
      ...(refreshToken ? { refresh_token: refreshToken } : {}),
    });
  };
  globalThis.fetch = fakeFetch;

  return {
    restore() {
      globalThis.fetch = realFetch;
    },
    refreshed,
    refreshRequests,
    revocationRequests,
    grantsOf({ sub }: ProviderProfile) {
      return grants.filter(({ profile }) => profile.sub === sub).map(({ revoked }) => ({ revoked }));
    },
    takeRevocationsDown() {
      revocationFailure = { status: 503, answer: { error: "internal_failure" } };
    },
    refuseRevocations() {
      revocationFailure = { status: 400, answer: { error: "invalid_request", error_description: "Bad Request" } };
    },
    failUserApi(url: string, failure: "unreachable" | number) {
      failingUserApi.set(url, failure);
    },
    takeRefreshesDown() {
      refreshesDown = true;
    },
    requireInteraction() {
      interactionRequired = true;
    },
    revokeEverything() {
      refreshable.clear();
      for (const grant of grants) grant.revoked = true;
    },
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
      approved.set(code, { profile, scope: grantedScopeOf(provider, authorization), offline: provider.offline(authorization) });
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

export function fakeGitHub() {
  return fakeProvider(github);
}

export function fakeLinear() {
  return fakeProvider(linear);
}

export function fakeMicrosoft() {
  return fakeProvider(microsoft);
}
