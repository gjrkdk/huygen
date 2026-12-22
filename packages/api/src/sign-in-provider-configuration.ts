import { providerNames, type ProviderKeys, type SignInProvider } from "@huygen/domain";

type Environment = Readonly<Record<string, string | undefined>>;

function signInFrom(provider: SignInProvider, environment: Environment): ProviderKeys | null {
  const name = providerNames[provider];
  const prefix = provider.toUpperCase();
  const variables = { clientId: `${prefix}_CLIENT_ID`, clientSecret: `${prefix}_CLIENT_SECRET` } satisfies Record<keyof ProviderKeys, string>;
  const clientId = environment[variables.clientId]?.trim();
  const clientSecret = environment[variables.clientSecret]?.trim();
  if (!clientId && !clientSecret) return null;
  if (!clientId || !clientSecret) {
    const [missing, set] = clientId ? [variables.clientSecret, variables.clientId] : [variables.clientId, variables.clientSecret];
    throw new Error(
      `Signing in with ${name} needs both ${variables.clientId} and ${variables.clientSecret}; set ${missing}, or leave out ${set} to run without ${name}.`,
    );
  }
  if (!environment.BETTER_AUTH_URL?.trim()) {
    throw new Error(`Signing in with ${name} needs BETTER_AUTH_URL, the address of this server, because ${name} sends people back to it.`);
  }
  return { clientId, clientSecret };
}

export function googleSignInFrom(environment: Environment) {
  return signInFrom("google", environment);
}

export function microsoftSignInFrom(environment: Environment) {
  return signInFrom("microsoft", environment);
}

export function gitHubSignInFrom(environment: Environment) {
  return signInFrom("github", environment);
}
