import { browserLanguageOf } from "@huygen/api";

const english = {
  heading: "Activity",
  explanation:
    "Connect GitHub so Huygen can suggest hours from what you did there yourself. This is apart from signing in with GitHub. Nothing becomes an hour until you approve it, and Huygen stores no activity.",
  statuses: { not_connected: "Not connected", connected: "Connected", disconnected: "Disconnected: Huygen no longer has access" },
  connect: "Connect GitHub",
  connectAgain: "Connect GitHub again",
  connectFailed: "Huygen could not start connecting GitHub. Try again.",
  disconnect: "Disconnect GitHub",
  disconnectFailed: "Huygen could not disconnect GitHub. Try again.",
  whatDisconnectingDoes: "Disconnecting revokes Huygen's access for suggestions at GitHub. Huygen keeps which suggestions you approved or ignored.",
  installedOn: "Huygen can read the private repositories of:",
  repositories: { all: "all repositories", selected: "selected repositories" },
  installedNowhere: "Huygen's app is not installed on any account or organization yet, so Huygen cannot read private repositories.",
  installationsUnavailable: "Huygen could not ask GitHub where its app is installed. Try again later.",
  install: "Add another account or organization",
  ownerInstalls: "In an organization you do not own, an owner has to install the app.",
  failed: "Connecting GitHub did not work. Try again.",
  problems: {
    account_already_linked_to_different_user: "This GitHub account is already connected to another Huygen account.",
    access_denied: "GitHub did not give Huygen access.",
  },
};

const dutch: typeof english = {
  heading: "Activiteit",
  explanation:
    "Koppel GitHub zodat Huygen uren kan voorstellen uit wat je daar zelf deed. Dit staat los van inloggen met GitHub. Niets wordt een uur tot je het goedkeurt, en Huygen bewaart geen activiteit.",
  statuses: { not_connected: "Niet gekoppeld", connected: "Gekoppeld", disconnected: "Ontkoppeld: Huygen heeft geen toegang meer" },
  connect: "GitHub koppelen",
  connectAgain: "GitHub opnieuw koppelen",
  connectFailed: "Huygen kon het koppelen van GitHub niet starten. Probeer het opnieuw.",
  disconnect: "GitHub ontkoppelen",
  disconnectFailed: "Huygen kon GitHub niet ontkoppelen. Probeer het opnieuw.",
  whatDisconnectingDoes: "Ontkoppelen trekt de toegang van Huygen voor voorstellen bij GitHub in. Huygen onthoudt welke voorstellen je hebt goedgekeurd of genegeerd.",
  installedOn: "Huygen kan de privérepository's lezen van:",
  repositories: { all: "alle repository's", selected: "geselecteerde repository's" },
  installedNowhere: "De app van Huygen is nog op geen enkel account of geen enkele organisatie geïnstalleerd, dus Huygen kan geen privérepository's lezen.",
  installationsUnavailable: "Huygen kon GitHub niet vragen waar zijn app is geïnstalleerd. Probeer het later opnieuw.",
  install: "Nog een account of organisatie toevoegen",
  ownerInstalls: "In een organisatie waarvan je geen eigenaar bent, moet een eigenaar de app installeren.",
  failed: "Het koppelen van GitHub is niet gelukt. Probeer het opnieuw.",
  problems: {
    account_already_linked_to_different_user: "Dit GitHub-account is al gekoppeld aan een ander account bij Huygen.",
    access_denied: "GitHub heeft Huygen geen toegang gegeven.",
  },
};

interface CameBack {
  provider?: string | string[] | undefined;
  error?: string | string[] | undefined;
}

export type ActivityConnectionTexts = typeof english & { problem?: string | undefined };

export function cameBackFromActivityConnection(provider: CameBack["provider"]) {
  return provider === "github-activity";
}

export function activityConnectionTextsFor(acceptLanguage: string | null, { provider, error }: CameBack = {}): ActivityConnectionTexts {
  const texts = browserLanguageOf(acceptLanguage ?? undefined) === "nl" ? dutch : english;
  if (!cameBackFromActivityConnection(provider) || typeof error !== "string") return texts;
  const { problems, failed } = texts;
  return { ...texts, problem: Object.hasOwn(problems, error) ? problems[error as keyof typeof problems] : failed };
}
