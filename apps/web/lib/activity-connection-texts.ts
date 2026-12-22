import { browserLanguageOf, providerNames, type ActivityConnection } from "@huygen/api";

type Provider = ActivityConnection["provider"];

const english = {
  heading: "Activity",
  explanation:
    "Connect the places where you work so Huygen can suggest hours from what you did there yourself. This is apart from signing in. Nothing becomes an hour until you approve it, and Huygen stores no activity.",
  statuses: { not_connected: "Not connected", connected: "Connected", disconnected: "Disconnected: Huygen no longer has access" },
  installedOn: "Huygen can read the private repositories of:",
  repositories: { all: "all repositories", selected: "selected repositories" },
  installedNowhere: "Huygen's app is not installed on any account or organization yet, so Huygen cannot read private repositories.",
  installationsUnavailable: "Huygen could not ask GitHub where its app is installed. Try again later.",
  install: "Add another account or organization",
  ownerInstalls: "In an organization you do not own, an owner has to install the app.",
};

const dutch: typeof english = {
  heading: "Activiteit",
  explanation:
    "Koppel de plekken waar je werkt, zodat Huygen uren kan voorstellen uit wat je daar zelf deed. Dit staat los van inloggen. Niets wordt een uur tot je het goedkeurt, en Huygen bewaart geen activiteit.",
  statuses: { not_connected: "Niet gekoppeld", connected: "Gekoppeld", disconnected: "Ontkoppeld: Huygen heeft geen toegang meer" },
  installedOn: "Huygen kan de privérepository's lezen van:",
  repositories: { all: "alle repository's", selected: "geselecteerde repository's" },
  installedNowhere: "De app van Huygen is nog op geen enkel account of geen enkele organisatie geïnstalleerd, dus Huygen kan geen privérepository's lezen.",
  installationsUnavailable: "Huygen kon GitHub niet vragen waar zijn app is geïnstalleerd. Probeer het later opnieuw.",
  install: "Nog een account of organisatie toevoegen",
  ownerInstalls: "In een organisatie waarvan je geen eigenaar bent, moet een eigenaar de app installeren.",
};

function englishFor(name: string) {
  return {
    name,
    connect: `Connect ${name}`,
    connectAgain: `Connect ${name} again`,
    connectFailed: `Huygen could not start connecting ${name}. Try again.`,
    disconnect: `Disconnect ${name}`,
    disconnectFailed: `Huygen could not disconnect ${name}. Try again.`,
    whatDisconnectingDoes: `Disconnecting revokes Huygen's access for suggestions at ${name}. Huygen keeps what you decided about suggestions.`,
    failed: `Connecting ${name} did not work. Try again.`,
    problems: {
      account_already_linked_to_different_user: `This ${name} account is already connected to another Huygen account.`,
      access_denied: `${name} did not give Huygen access.`,
    },
  };
}

function dutchFor(name: string): ReturnType<typeof englishFor> {
  return {
    name,
    connect: `${name} koppelen`,
    connectAgain: `${name} opnieuw koppelen`,
    connectFailed: `Huygen kon het koppelen van ${name} niet starten. Probeer het opnieuw.`,
    disconnect: `${name} ontkoppelen`,
    disconnectFailed: `Huygen kon ${name} niet ontkoppelen. Probeer het opnieuw.`,
    whatDisconnectingDoes: `Ontkoppelen trekt de toegang van Huygen voor voorstellen bij ${name} in. Huygen onthoudt wat je over voorstellen hebt beslist.`,
    failed: `Het koppelen van ${name} is niet gelukt. Probeer het opnieuw.`,
    problems: {
      account_already_linked_to_different_user: `Dit ${name}-account is al gekoppeld aan een ander account bij Huygen.`,
      access_denied: `${name} heeft Huygen geen toegang gegeven.`,
    },
  };
}

interface CameBack {
  provider?: string | string[] | undefined;
  error?: string | string[] | undefined;
}

export type ActivityConnectionTexts = typeof english & {
  providers: Record<Provider, ReturnType<typeof englishFor>>;
  problem?: string | undefined;
};

const providerIds: Record<string, Provider> = { "github-activity": "github", "linear-activity": "linear" };

function providerCameBackFrom(provider: CameBack["provider"]) {
  return typeof provider === "string" && Object.hasOwn(providerIds, provider) ? providerIds[provider] : undefined;
}

export function cameBackFromActivityConnection(provider: CameBack["provider"]) {
  return providerCameBackFrom(provider) !== undefined;
}

export function activityConnectionTextsFor(acceptLanguage: string | null, { provider, error }: CameBack = {}): ActivityConnectionTexts {
  const [shared, textsFor] = browserLanguageOf(acceptLanguage ?? undefined) === "nl" ? [dutch, dutchFor] : [english, englishFor];
  const texts = { ...shared, providers: { github: textsFor(providerNames.github), linear: textsFor(providerNames.linear) } };
  const cameBackFrom = providerCameBackFrom(provider);
  if (!cameBackFrom || typeof error !== "string") return texts;
  const { problems, failed } = texts.providers[cameBackFrom];
  return { ...texts, problem: Object.hasOwn(problems, error) ? problems[error as keyof typeof problems] : failed };
}
