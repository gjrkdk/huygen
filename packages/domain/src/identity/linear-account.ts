import { providerTimeoutMilliseconds } from "./provider-tokens";

export const linearTokenUrl = "https://api.linear.app/oauth/token";

export const linearRevocationUrl = "https://api.linear.app/oauth/revoke";

const linearApi = "https://api.linear.app/graphql";

interface ViewerAnswer {
  data?: { viewer: { id: string; name: string } } | null;
}

export async function linearAccountWithoutAddress({ accessToken }: { accessToken?: string | undefined }) {
  if (!accessToken) return null;
  try {
    const response = await fetch(linearApi, {
      method: "POST",
      headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
      body: JSON.stringify({ query: "query Account { viewer { id name } }" }),
      signal: AbortSignal.timeout(providerTimeoutMilliseconds),
    });
    const { data } = (await response.json()) as ViewerAnswer;
    if (data) return { ...data.viewer, emailVerified: false };
    console.error(`Linear answered ${response.status} without the account that connects.`);
  } catch (error) {
    console.error("Linear could not be read for the account that connects:", error);
  }
  return null;
}
