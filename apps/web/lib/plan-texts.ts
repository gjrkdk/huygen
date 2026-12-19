import { browserLanguageOf } from "@huygen/api";

interface FreeAccess {
  daysOfFreeAccessLeft: number;
  freeAccessUntil: Date;
}

function dateIn(locale: string) {
  const format = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return (moment: Date) => format.format(moment);
}

const englishDate = dateIn("en-GB");
const dutchDate = dateIn("nl-NL");

const english = {
  title: "Plan",
  settingsDescription: "See the plan of the workspace and how long its free access lasts.",
  settingsLink: "See the plan",
  backToSettings: "Settings",
  planName: { paid: "Paid plan", free: "Free plan" },
  freeAccess: ({ daysOfFreeAccessLeft, freeAccessUntil }: FreeAccess) =>
    daysOfFreeAccessLeft === 0
      ? `Free access ended on ${englishDate(freeAccessUntil)}.`
      : `${daysOfFreeAccessLeft} ${daysOfFreeAccessLeft === 1 ? "day" : "days"} of free access left, until ${englishDate(freeAccessUntil)}.`,
};

export type PlanTexts = typeof english;

const dutch: PlanTexts = {
  title: "Abonnement",
  settingsDescription: "Bekijk het abonnement van de workspace en hoe lang de gratis toegang duurt.",
  settingsLink: "Bekijk het abonnement",
  backToSettings: "Instellingen",
  planName: { paid: "Betaald abonnement", free: "Gratis abonnement" },
  freeAccess: ({ daysOfFreeAccessLeft, freeAccessUntil }) =>
    daysOfFreeAccessLeft === 0
      ? `De gratis toegang is afgelopen op ${dutchDate(freeAccessUntil)}.`
      : `Nog ${daysOfFreeAccessLeft} ${daysOfFreeAccessLeft === 1 ? "dag" : "dagen"} gratis toegang, tot ${dutchDate(freeAccessUntil)}.`,
};

export function planTextsFor(acceptLanguage: string | null): PlanTexts {
  return browserLanguageOf(acceptLanguage ?? undefined) === "nl" ? dutch : english;
}
