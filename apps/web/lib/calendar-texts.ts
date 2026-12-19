import { browserLanguageOf } from "@huygen/api";

const english = {
  calendar: "Calendar",
  explanation: "Huygen shows the events of your Google calendar as suggested hours on the time page. Nothing becomes an hour until you approve it, and Huygen stores no events.",
  googleCalendar: "Google calendar",
  statuses: { not_connected: "Not connected", connected: "Connected", disconnected: "Disconnected: Huygen can no longer read it" },
  connect: "Connect Google calendar",
  connectAgain: "Connect again",
  unreachable: "Huygen could not start connecting your Google calendar. Try again.",
  failed: "Connecting your Google calendar did not work. Try again.",
  problems: {
    email_does_not_match: "This Google account has another email address than your Huygen account. Connect the calendar of the Google account with the same address.",
    account_already_linked_to_different_user: "This Google account is already connected to another Huygen account.",
    access_denied: "Google did not give Huygen access to your calendar.",
  },
  suggested: "Suggested from your calendar",
  noTitle: "No title",
  project: "Project",
  chooseProject: "Choose a project",
  task: "Task",
  noTask: "No task",
  start: "Start",
  end: "End",
  note: "Note",
  approve: "Approve",
  change: "Change",
  ignore: "Ignore",
  approveAll: "Approve all with a project",
  approveFailed: "The suggestion could not be approved. Try again.",
  approveAllFailed: "The suggestions could not be approved. Try again.",
  ignoreFailed: "The suggestion could not be ignored. Try again.",
  loadFailed: "Your calendar could not be read. Try again later.",
  disconnected: "Your Google calendar needs connecting again before Huygen can suggest hours.",
  reconnectOnProfile: "Connect it on your profile.",
  to: "to",
};

export type CalendarTexts = Omit<typeof english, "problems" | "failed"> & { problem?: string | undefined };

const dutch: typeof english = {
  calendar: "Agenda",
  explanation: "Huygen toont de afspraken uit je Google-agenda als voorgestelde uren op de urenpagina. Niets wordt een uur tot je het goedkeurt, en Huygen bewaart geen afspraken.",
  googleCalendar: "Google-agenda",
  statuses: { not_connected: "Niet gekoppeld", connected: "Gekoppeld", disconnected: "Ontkoppeld: Huygen kan hem niet meer lezen" },
  connect: "Google-agenda koppelen",
  connectAgain: "Opnieuw koppelen",
  unreachable: "Huygen kon het koppelen van je Google-agenda niet starten. Probeer het opnieuw.",
  failed: "Het koppelen van je Google-agenda is niet gelukt. Probeer het opnieuw.",
  problems: {
    email_does_not_match: "Dit Google-account heeft een ander e-mailadres dan je account bij Huygen. Koppel de agenda van het Google-account met hetzelfde adres.",
    account_already_linked_to_different_user: "Dit Google-account is al gekoppeld aan een ander account bij Huygen.",
    access_denied: "Google heeft Huygen geen toegang tot je agenda gegeven.",
  },
  suggested: "Voorgesteld uit je agenda",
  noTitle: "Geen titel",
  project: "Project",
  chooseProject: "Kies een project",
  task: "Taak",
  noTask: "Geen taak",
  start: "Begin",
  end: "Eind",
  note: "Notitie",
  approve: "Goedkeuren",
  change: "Wijzigen",
  ignore: "Negeren",
  approveAll: "Alles met een project goedkeuren",
  approveFailed: "Het voorstel kon niet worden goedgekeurd. Probeer het opnieuw.",
  approveAllFailed: "De voorstellen konden niet worden goedgekeurd. Probeer het opnieuw.",
  ignoreFailed: "Het voorstel kon niet worden genegeerd. Probeer het opnieuw.",
  loadFailed: "Je agenda kon niet worden gelezen. Probeer het later opnieuw.",
  disconnected: "Je Google-agenda moet opnieuw gekoppeld worden voordat Huygen uren kan voorstellen.",
  reconnectOnProfile: "Koppel hem op je profiel.",
  to: "tot",
};

export function calendarTextsFor(acceptLanguage: string | null, error?: string | string[] | undefined): CalendarTexts {
  const { problems, failed, ...texts } = browserLanguageOf(acceptLanguage ?? undefined) === "nl" ? dutch : english;
  const code = typeof error === "string" ? error : undefined;
  const problem = code === undefined ? undefined : Object.hasOwn(problems, code) ? problems[code as keyof typeof problems] : failed;
  return { ...texts, problem };
}
