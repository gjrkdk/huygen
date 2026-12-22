import { gitHubApi, gitHubTokenUrl } from "./github-account";
import { linearRevocationUrl } from "./linear-account";
import { freshAccessTokenOf, providerTimeoutMilliseconds, refreshTokens, type StoredTokens } from "./provider-tokens";
import { providerNames, type ConnectedProvider, type ProviderKeys } from "./social-sign-in";

export class GrantNotRevoked extends Error {
  constructor(provider: ConnectedProvider) {
    super(`Huygen could not reach ${providerNames[provider]} to revoke its access. Try again in a moment.`);
  }
}

export interface Grant {
  provider: ConnectedProvider;
  tokens: StoredTokens;
}

export type KeysOfProviders = Partial<Record<ConnectedProvider, ProviderKeys | null | undefined>>;

async function answerTo(provider: ConnectedProvider, url: string, request: RequestInit) {
  return fetch(url, { ...request, signal: AbortSignal.timeout(providerTimeoutMilliseconds) }).catch(() => {
    throw new GrantNotRevoked(provider);
  });
}

async function revokedAlreadyAtGoogle(response: Response) {
  if (response.status !== 400) return false;
  const answer = (await response.json().catch(() => ({}))) as { error?: string };
  return answer.error === "invalid_token";
}

async function revokeAtGoogle({ accessToken, refreshToken }: StoredTokens) {
  const token = refreshToken ?? accessToken;
  if (!token) return;
  const response = await answerTo("google", "https://oauth2.googleapis.com/revoke", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token }),
  });
  if (!response.ok && !(await revokedAlreadyAtGoogle(response))) throw new GrantNotRevoked("google");
}

async function accessTokenToRevokeAtGitHub(tokens: StoredTokens, keys: ProviderKeys) {
  const fresh = freshAccessTokenOf(tokens);
  if (fresh || !tokens.refreshToken) return fresh ?? tokens.accessToken;
  const refresh = await refreshTokens({ tokenUrl: gitHubTokenUrl }, keys, tokens.refreshToken);
  if (refresh.outcome === "unavailable") throw new GrantNotRevoked("github");
  return refresh.outcome === "refreshed" ? refresh.tokens.accessToken : null;
}

async function revokeAtGitHub(tokens: StoredTokens, keys: ProviderKeys | null | undefined) {
  if (!keys) throw new GrantNotRevoked("github");
  const accessToken = await accessTokenToRevokeAtGitHub(tokens, keys);
  if (!accessToken) return;
  const response = await answerTo("github", `${gitHubApi}/applications/${encodeURIComponent(keys.clientId)}/token`, {
    method: "DELETE",
    headers: {
      authorization: `Basic ${Buffer.from(`${keys.clientId}:${keys.clientSecret}`).toString("base64")}`,
      accept: "application/vnd.github+json",
      "content-type": "application/json",
      "user-agent": "Huygen",
    },
    body: JSON.stringify({ access_token: accessToken }),
  });
  if (!response.ok && response.status !== 404) throw new GrantNotRevoked("github");
}

async function revokeTokenAtLinear(token: string | null, hint: "refresh_token" | "access_token") {
  if (!token) return;
  const response = await answerTo("linear", linearRevocationUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token, token_type_hint: hint }),
  });
  const isNoLongerValid = response.status === 400 || response.status === 401;
  if (!response.ok && !isNoLongerValid) throw new GrantNotRevoked("linear");
}

async function revokeAtLinear({ accessToken, refreshToken }: StoredTokens) {
  await revokeTokenAtLinear(refreshToken, "refresh_token");
  await revokeTokenAtLinear(accessToken, "access_token");
}

async function cannotBeRevoked() {}

const revocations: Record<ConnectedProvider, (tokens: StoredTokens, keys: ProviderKeys | null | undefined) => Promise<void>> = {
  google: revokeAtGoogle,
  microsoft: cannotBeRevoked,
  github: revokeAtGitHub,
  linear: revokeAtLinear,
};

export async function revokeGrant({ provider, tokens }: Grant, keys: KeysOfProviders = {}) {
  await revocations[provider](tokens, keys[provider]);
}

export async function revokeEveryGrant(grants: Grant[], keys: KeysOfProviders) {
  const revoked = await Promise.allSettled(grants.map((grant) => revokeGrant(grant, keys)));
  for (const result of revoked) {
    if (result.status === "rejected") console.error("A grant could not be revoked at its provider:", result.reason);
  }
}
