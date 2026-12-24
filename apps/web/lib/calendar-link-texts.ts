import { browserLanguageOf, type CalendarLinkRefusalReason } from "@huygen/api";

const english = {
  heading: "Calendar links",
  explanation:
    "A calendar link is an address that gives one calendar, read only. Apple Calendar gives one when you make an iCloud calendar public, and Proton Calendar, Fastmail and Nextcloud have them too.",
  secrecy: "Anyone who has the link can read that calendar. Huygen keeps it to itself and does not show it again after you add it.",
  ending:
    "To end a link, turn off the sharing at your calendar service. An iCloud link never changes, so if it leaked, turn off Public Calendar and make a new calendar. Removing a link here only stops Huygen from reading it.",
  guide: "How to get the link of your calendar",
  address: "Link of the calendar",
  add: "Add calendar link",
  addFailed: "The calendar link could not be added. Try again.",
  tooOften: "You tried to add a calendar link too often. Try again later.",
  endsIn: "ends in",
  added: "Added",
  stoppedWorkingSince: "Stopped working since",
  whatToDo: "Share the calendar again at your calendar service. If the link stays the same, it works again by itself. If the service gives a new link, add that one and remove this one.",
  stoppedWorking: "This calendar link stopped working, so Huygen suggests no hours from it:",
  seeProfile: "See what you can do on your profile.",
  remove: "Remove",
  removeFailed: "The calendar link could not be removed. Try again.",
  dateLocale: "en-GB",
  refusals: {
    invalid_address: "This is not a link. Paste the whole link of your calendar.",
    not_https: "Huygen only reads links that start with https:// or webcal://.",
    not_public: "Huygen does not read links to a private network.",
    not_a_calendar: "There is no calendar at this link. Copy the link of the calendar itself, in the iCalendar format.",
    too_large: "This calendar is too large. Huygen reads calendars of at most 5 MB.",
    too_slow: "It took too long to read this calendar. Try again later.",
    too_many_redirects: "This link leads on to too many other links.",
    failed: "The calendar could not be reached. Check the link, or try again later.",
    stopped_working: "The calendar is not shared at this link. Check the link and the sharing at your calendar service.",
    too_many_links: "You have 5 calendar links, the most Huygen keeps. Remove one first.",
    already_added: "You added this link before.",
  } satisfies Record<CalendarLinkRefusalReason, string>,
};

export type CalendarLinkTexts = typeof english;

const dutch: CalendarLinkTexts = {
  heading: "Agendalinks",
  explanation:
    "Een agendalink is een adres dat één agenda geeft, alleen om te lezen. Apple Agenda geeft er een als je een iCloud-agenda openbaar maakt, en Proton Calendar, Fastmail en Nextcloud hebben ze ook.",
  secrecy: "Iedereen die de link heeft, kan die agenda lezen. Huygen houdt hem voor zich en toont hem niet meer nadat je hem hebt toegevoegd.",
  ending:
    "Je beëindigt een link door het delen uit te zetten bij je agendadienst. Een iCloud-link verandert nooit, dus is hij uitgelekt, zet dan Openbare agenda uit en maak een nieuwe agenda. Een link hier verwijderen zorgt er alleen voor dat Huygen hem niet meer leest.",
  guide: "Zo krijg je de link van je agenda (in het Engels)",
  address: "Link van de agenda",
  add: "Agendalink toevoegen",
  addFailed: "De agendalink kon niet worden toegevoegd. Probeer het opnieuw.",
  tooOften: "Je hebt te vaak geprobeerd een agendalink toe te voegen. Probeer het later opnieuw.",
  endsIn: "eindigt op",
  added: "Toegevoegd op",
  stoppedWorkingSince: "Werkt niet meer sinds",
  whatToDo: "Deel de agenda opnieuw bij je agendadienst. Blijft de link hetzelfde, dan werkt hij vanzelf weer. Geeft de dienst een nieuwe link, voeg die dan toe en verwijder deze.",
  stoppedWorking: "Deze agendalink werkt niet meer, dus Huygen stelt er geen uren uit voor:",
  seeProfile: "Bekijk op je profiel wat je kunt doen.",
  remove: "Verwijderen",
  removeFailed: "De agendalink kon niet worden verwijderd. Probeer het opnieuw.",
  dateLocale: "nl-NL",
  refusals: {
    invalid_address: "Dit is geen link. Plak de hele link van je agenda.",
    not_https: "Huygen leest alleen links die beginnen met https:// of webcal://.",
    not_public: "Huygen leest geen links naar een privénetwerk.",
    not_a_calendar: "Er staat geen agenda op deze link. Kopieer de link van de agenda zelf, in het iCalendar-formaat.",
    too_large: "Deze agenda is te groot. Huygen leest agenda's van hooguit 5 MB.",
    too_slow: "Het lezen van deze agenda duurde te lang. Probeer het later opnieuw.",
    too_many_redirects: "Deze link verwijst te vaak door naar een andere link.",
    failed: "De agenda was niet bereikbaar. Controleer de link of probeer het later opnieuw.",
    stopped_working: "De agenda wordt niet gedeeld op deze link. Controleer de link en het delen bij je agendadienst.",
    too_many_links: "Je hebt 5 agendalinks, het hoogste aantal dat Huygen bewaart. Verwijder er eerst een.",
    already_added: "Je hebt deze link al eerder toegevoegd.",
  },
};

export function calendarLinkTextsFor(acceptLanguage: string | null): CalendarLinkTexts {
  return browserLanguageOf(acceptLanguage ?? undefined) === "nl" ? dutch : english;
}
