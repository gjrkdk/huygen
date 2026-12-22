import { browserLanguageOf } from "@huygen/api";

type CalendarProvider = "google" | "microsoft";

const providerName: Record<CalendarProvider, string> = { google: "Google", microsoft: "Microsoft" };

const keptDecisions = { en: "Huygen keeps which events you approved or ignored.", nl: "Huygen onthoudt welke afspraken je hebt goedgekeurd of genegeerd." };

const whatDisconnectingDoes: Record<"en" | "nl", Record<CalendarProvider, string>> = {
  en: {
    google: `Disconnecting revokes Huygen's access at Google, also for signing in with Google, which then asks for your consent again. ${keptDecisions.en}`,
    microsoft: `Disconnecting deletes Huygen's tokens. Microsoft gives apps no way to withdraw your consent, so remove Huygen yourself at account.live.com/consent/Manage for a personal account or myapps.microsoft.com for a work account. ${keptDecisions.en}`,
  },
  nl: {
    google: `Ontkoppelen trekt de toegang van Huygen bij Google in, ook voor inloggen met Google, dat dan opnieuw om je toestemming vraagt. ${keptDecisions.nl}`,
    microsoft: `Ontkoppelen verwijdert de tokens van Huygen. Microsoft laat apps je toestemming niet intrekken, dus verwijder Huygen zelf op account.live.com/consent/Manage voor een persoonlijk account of myapps.microsoft.com voor een werkaccount. ${keptDecisions.nl}`,
  },
};

function englishProvider(provider: CalendarProvider) {
  const name = providerName[provider];
  return {
    whatDisconnectingDoes: whatDisconnectingDoes.en[provider],
    calendar: `${name} calendar`,
    connect: `Connect ${name} calendar`,
    connectAgain: `Connect ${name} calendar again`,
    unreachable: `Huygen could not start connecting your ${name} calendar. Try again.`,
    disconnected: `Your ${name} calendar needs connecting again before Huygen can suggest its hours.`,
    disconnect: `Disconnect ${name} calendar`,
    disconnectFailed: `Huygen could not disconnect your ${name} calendar. Try again.`,
  };
}

function englishProblems(name: string) {
  return {
    failed: `Connecting your ${name} calendar did not work. Try again.`,
    problems: {
      email_does_not_match: `This ${name} account has another email address than your Huygen account. Connect the calendar of the ${name} account with the same address.`,
      account_already_linked_to_different_user: `This ${name} account is already connected to another Huygen account.`,
      access_denied: `${name} did not give Huygen access to your calendar.`,
    },
  };
}

function dutchProvider(provider: CalendarProvider): ReturnType<typeof englishProvider> {
  const name = providerName[provider];
  return {
    whatDisconnectingDoes: whatDisconnectingDoes.nl[provider],
    calendar: `${name}-agenda`,
    connect: `${name}-agenda koppelen`,
    connectAgain: `${name}-agenda opnieuw koppelen`,
    unreachable: `Huygen kon het koppelen van je ${name}-agenda niet starten. Probeer het opnieuw.`,
    disconnected: `Je ${name}-agenda moet opnieuw gekoppeld worden voordat Huygen er uren uit kan voorstellen.`,
    disconnect: `${name}-agenda ontkoppelen`,
    disconnectFailed: `Huygen kon je ${name}-agenda niet ontkoppelen. Probeer het opnieuw.`,
  };
}

function dutchProblems(name: string): ReturnType<typeof englishProblems> {
  return {
    failed: `Het koppelen van je ${name}-agenda is niet gelukt. Probeer het opnieuw.`,
    problems: {
      email_does_not_match: `Dit ${name}-account heeft een ander e-mailadres dan je account bij Huygen. Koppel de agenda van het ${name}-account met hetzelfde adres.`,
      account_already_linked_to_different_user: `Dit ${name}-account is al gekoppeld aan een ander account bij Huygen.`,
      access_denied: `${name} heeft Huygen geen toegang tot je agenda gegeven.`,
    },
  };
}

type ProviderProblems = ReturnType<typeof englishProblems>["problems"];

const english = {
  calendar: "Calendar",
  explanation:
    "Huygen shows the events of the calendars you connect as suggested hours on the time page. Nothing becomes an hour until you approve it, and Huygen stores no events.",
  statuses: { not_connected: "Not connected", connected: "Connected", disconnected: "Disconnected: Huygen can no longer read it" },
  suggested: "Suggested from your calendar",
  noTitle: "No title",
  project: "Project",
  chooseProject: "Choose a project",
  task: "Task",
  noTask: "No task",
  start: "Start",
  end: "End",
  duration: "Duration",
  durationExample: "1:30 or 1.5",
  orTimes: "or",
  note: "Note",
  approve: "Approve",
  change: "Change",
  ignore: "Ignore",
  approveAll: "Approve all with a project",
  approveFailed: "The suggestion could not be approved. Try again.",
  approveAllFailed: "The suggestions could not be approved. Try again.",
  ignoreFailed: "The suggestion could not be ignored. Try again.",
  loadFailed: "Your calendar could not be read. Try again later.",
  disconnected: "Your calendar needs connecting again before Huygen can suggest hours.",
  reconnectOnProfile: "Connect it on your profile.",
  to: "to",
};

const dutch: typeof english = {
  calendar: "Agenda",
  explanation:
    "Huygen toont de afspraken uit de agenda's die je koppelt als voorgestelde uren op de urenpagina. Niets wordt een uur tot je het goedkeurt, en Huygen bewaart geen afspraken.",
  statuses: { not_connected: "Niet gekoppeld", connected: "Gekoppeld", disconnected: "Ontkoppeld: Huygen kan hem niet meer lezen" },
  suggested: "Voorgesteld uit je agenda",
  noTitle: "Geen titel",
  project: "Project",
  chooseProject: "Kies een project",
  task: "Taak",
  noTask: "Geen taak",
  start: "Begin",
  end: "Eind",
  duration: "Duur",
  durationExample: "1:30 of 1,5",
  orTimes: "of",
  note: "Notitie",
  approve: "Goedkeuren",
  change: "Wijzigen",
  ignore: "Negeren",
  approveAll: "Alles met een project goedkeuren",
  approveFailed: "Het voorstel kon niet worden goedgekeurd. Probeer het opnieuw.",
  approveAllFailed: "De voorstellen konden niet worden goedgekeurd. Probeer het opnieuw.",
  ignoreFailed: "Het voorstel kon niet worden genegeerd. Probeer het opnieuw.",
  loadFailed: "Je agenda kon niet worden gelezen. Probeer het later opnieuw.",
  disconnected: "Je agenda moet opnieuw gekoppeld worden voordat Huygen uren kan voorstellen.",
  reconnectOnProfile: "Koppel hem op je profiel.",
  to: "tot",
};

export type CalendarProviderTexts = ReturnType<typeof englishProvider>;

export type CalendarTexts = typeof english & {
  providers: Record<CalendarProvider, CalendarProviderTexts>;
  problem?: { provider: CalendarProvider; text: string } | undefined;
};

export function cameBackFromCalendar(provider: string | string[] | undefined) {
  return calendarOfReturn(provider) !== undefined;
}

function calendarOfReturn(provider: string | string[] | undefined): CalendarProvider | undefined {
  if (provider === "google-calendar") return "google";
  if (provider === "microsoft-calendar") return "microsoft";
  return undefined;
}

function problemOf(
  { provider, error }: { provider?: string | string[] | undefined; error?: string | string[] | undefined },
  problemTexts: (name: string) => ReturnType<typeof englishProblems>,
) {
  const calendar = calendarOfReturn(provider);
  if (calendar === undefined || typeof error !== "string") return undefined;
  const { failed, problems } = problemTexts(providerName[calendar]);
  return { provider: calendar, text: Object.hasOwn(problems, error) ? problems[error as keyof ProviderProblems] : failed };
}

export function calendarTextsFor(acceptLanguage: string | null, cameBack: { provider?: string | string[] | undefined; error?: string | string[] | undefined } = {}): CalendarTexts {
  const dutchBrowser = browserLanguageOf(acceptLanguage ?? undefined) === "nl";
  const texts = dutchBrowser ? dutch : english;
  const providerTexts = dutchBrowser ? dutchProvider : englishProvider;
  const providers = { google: providerTexts("google"), microsoft: providerTexts("microsoft") };
  return { ...texts, providers, problem: problemOf(cameBack, dutchBrowser ? dutchProblems : englishProblems) };
}
