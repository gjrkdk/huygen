import type { GoogleKeys } from "@huygen/domain";

const variables = { clientId: "GOOGLE_CLIENT_ID", clientSecret: "GOOGLE_CLIENT_SECRET" } as const satisfies Record<keyof GoogleKeys, string>;

export function googleSignInFrom(environment: Readonly<Record<string, string | undefined>>): GoogleKeys | null {
  const clientId = environment[variables.clientId]?.trim();
  const clientSecret = environment[variables.clientSecret]?.trim();
  if (!clientId && !clientSecret) return null;
  if (!clientId || !clientSecret) {
    const [missing, set] = clientId ? [variables.clientSecret, variables.clientId] : [variables.clientId, variables.clientSecret];
    throw new Error(
      `Signing in with Google needs both ${variables.clientId} and ${variables.clientSecret}; set ${missing}, or leave out ${set} to run without Google.`,
    );
  }
  if (!environment.BETTER_AUTH_URL?.trim()) {
    throw new Error("Signing in with Google needs BETTER_AUTH_URL, the address of this server, because Google sends people back to it.");
  }
  return { clientId, clientSecret };
}
