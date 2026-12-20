import { providerNames, type SignInProvider } from "./social-sign-in";

export class GrantNotRevoked extends Error {
  constructor(provider: SignInProvider) {
    super(`Huygen could not reach ${providerNames[provider]} to revoke its access. Try again in a moment.`);
  }
}

export interface Grant {
  provider: SignInProvider;
  token: string;
}

export function grantOf(provider: SignInProvider, { accessToken, refreshToken }: { accessToken: string | null; refreshToken: string | null }): Grant | null {
  const token = refreshToken ?? accessToken;
  return token ? { provider, token } : null;
}

const revocationUrls: Partial<Record<SignInProvider, string>> = { google: "https://oauth2.googleapis.com/revoke" };

export const providerTimeoutMilliseconds = 30_000;

async function revokedAlready(response: Response) {
  if (response.status !== 400) return false;
  const answer = (await response.json().catch(() => ({}))) as { error?: string };
  return answer.error === "invalid_token";
}

export async function revokeGrant({ provider, token }: Grant) {
  const url = revocationUrls[provider];
  if (!url) return;
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token }),
    signal: AbortSignal.timeout(providerTimeoutMilliseconds),
  }).catch(() => {
    throw new GrantNotRevoked(provider);
  });
  if (!response.ok && !(await revokedAlready(response))) throw new GrantNotRevoked(provider);
}

export async function revokeEveryGrant(grants: Grant[]) {
  const revoked = await Promise.allSettled(grants.map(revokeGrant));
  for (const result of revoked) {
    if (result.status === "rejected") console.error("A grant could not be revoked at its provider:", result.reason);
  }
}
