import type { ProviderKeys } from "./social-sign-in";

export const providerTimeoutMilliseconds = 30_000;

export interface StoredTokens {
  accessToken: string | null;
  refreshToken: string | null;
  accessTokenExpiresAt: Date | null;
}

export interface TokenEndpoint {
  tokenUrl: string;
  refreshScope?: string;
}

type Refresh =
  | { outcome: "refreshed"; tokens: { accessToken: string; accessTokenExpiresAt: Date; refreshToken?: string } }
  | { outcome: "ended" }
  | { outcome: "unavailable" };

interface RefreshAnswer {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  error?: string;
}

const grantNoLongerWorks = ["invalid_grant", "interaction_required", "bad_refresh_token"];

const refreshAheadMilliseconds = 60_000;

export function freshAccessTokenOf({ accessToken, accessTokenExpiresAt }: StoredTokens) {
  const fresh = accessTokenExpiresAt !== null && accessTokenExpiresAt.getTime() - Date.now() > refreshAheadMilliseconds;
  return fresh ? accessToken : null;
}

export async function refreshTokens({ tokenUrl, refreshScope }: TokenEndpoint, keys: ProviderKeys, refreshToken: string): Promise<Refresh> {
  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: keys.clientId,
      client_secret: keys.clientSecret,
      ...(refreshScope ? { scope: refreshScope } : {}),
    }),
    signal: AbortSignal.timeout(providerTimeoutMilliseconds),
  }).catch(() => null);
  if (!response) return { outcome: "unavailable" };
  const answer = (await response.json().catch(() => ({}))) as RefreshAnswer;
  if (answer.error && grantNoLongerWorks.includes(answer.error)) return { outcome: "ended" };
  if (!response.ok || !answer.access_token) return { outcome: "unavailable" };
  return {
    outcome: "refreshed",
    tokens: {
      accessToken: answer.access_token,
      accessTokenExpiresAt: new Date(Date.now() + (answer.expires_in ?? 3600) * 1000),
      ...(answer.refresh_token ? { refreshToken: answer.refresh_token } : {}),
    },
  };
}
