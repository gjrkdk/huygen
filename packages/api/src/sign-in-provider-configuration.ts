import { providerNames, type ConnectedProvider, type ProviderKeys, type SignInProvider } from "@huygen/domain";

type Environment = Readonly<Record<string, string | undefined>>;

function keysFrom(provider: ConnectedProvider, use: string, environment: Environment): ProviderKeys | null {
  const name = providerNames[provider];
  const prefix = provider.toUpperCase();
  const variables = { clientId: `${prefix}_CLIENT_ID`, clientSecret: `${prefix}_CLIENT_SECRET` } satisfies Record<keyof ProviderKeys, string>;
  const clientId = environment[variables.clientId]?.trim();
  const clientSecret = environment[variables.clientSecret]?.trim();
  if (!clientId && !clientSecret) return null;
  if (!clientId || !clientSecret) {
    const [missing, set] = clientId ? [variables.clientSecret, variables.clientId] : [variables.clientId, variables.clientSecret];
    throw new Error(
      `${use} needs both ${variables.clientId} and ${variables.clientSecret}; set ${missing}, or leave out ${set} to run without ${name}.`,
    );
  }
  if (!environment.BETTER_AUTH_URL?.trim()) {
    throw new Error(`${use} needs BETTER_AUTH_URL, the address of this server, because ${name} sends people back to it.`);
  }
  return { clientId, clientSecret };
}

function signInFrom(provider: SignInProvider, environment: Environment) {
  return keysFrom(provider, `Signing in with ${providerNames[provider]}`, environment);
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

export function linearConnectionFrom(environment: Environment) {
  return keysFrom("linear", "Connecting Linear for suggestions", environment);
}

export function gitHubAppSlugFrom(environment: Environment) {
  const slug = environment.GITHUB_APP_SLUG?.trim();
  if (!slug) return null;
  if (!/^[a-z0-9-]+$/i.test(slug)) {
    throw new Error(`GITHUB_APP_SLUG is "${slug}"; set it to the last part of the address of your GitHub App, https://github.com/apps/<slug>.`);
  }
  if (!gitHubSignInFrom(environment)) {
    throw new Error(
      "Connecting GitHub for suggestions needs GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET next to GITHUB_APP_SLUG; set them, or leave out GITHUB_APP_SLUG to run without the connection.",
    );
  }
  return slug;
}
