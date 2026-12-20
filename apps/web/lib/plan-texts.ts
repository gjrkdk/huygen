import { browserLanguageOf } from "@huygen/api";
import { formatMoneyIn } from "@huygen/api/format";

interface FreeAccess {
  daysOfFreeAccessLeft: number;
  freeAccessUntil: Date;
}

export type Interval = "month" | "year";

interface Paying {
  interval: Interval;
  quantity: number;
  currentPeriodEnd: Date;
  cancelAt: Date;
  pricePerMember: { amount: number; currency: string };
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
  price: ({ interval, pricePerMember }: Pick<Paying, "interval" | "pricePerMember">) =>
    `${formatMoneyIn("en", pricePerMember)} per member per ${interval}, plus tax.`,
  members: ({ quantity }: Pick<Paying, "quantity">) =>
    quantity === 1 ? "1 member counts, the owner." : `${quantity} members count, owner included.`,
  nextPayment: ({ currentPeriodEnd }: Pick<Paying, "currentPeriodEnd">) => `Next payment on ${englishDate(currentPeriodEnd)}.`,
  endsOn: ({ cancelAt }: Pick<Paying, "cancelAt">) => `The paid plan ends on ${englishDate(cancelAt)}. After that the workspace has the free plan.`,
  paymentFailed: "The last payment for the plan failed. Stripe tries again in the coming days; update the card to keep the paid plan.",
  openPortal: "Manage the subscription",
  portalFailed: "The Stripe customer portal could not be opened. Try again.",
  choose: "Pay for every member of the workspace, owner included. Stripe adds the tax when you pay.",
  checkoutCompleted: "Thank you for paying. The paid plan shows here as soon as Stripe confirms the payment; reload the page in a moment.",
  pay: { month: "Pay monthly", year: "Pay yearly" } satisfies Record<Interval, string>,
  checkoutFailed: "Stripe Checkout could not be opened. Try again.",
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
  price: ({ interval, pricePerMember }) =>
    `${formatMoneyIn("nl", pricePerMember)} per lid per ${interval === "month" ? "maand" : "jaar"}, exclusief belasting.`,
  members: ({ quantity }) => (quantity === 1 ? "1 lid telt mee, de eigenaar." : `${quantity} leden tellen mee, de eigenaar inbegrepen.`),
  nextPayment: ({ currentPeriodEnd }) => `Volgende betaling op ${dutchDate(currentPeriodEnd)}.`,
  endsOn: ({ cancelAt }) => `Het betaalde abonnement loopt af op ${dutchDate(cancelAt)}. Daarna heeft de workspace het gratis abonnement.`,
  paymentFailed:
    "De laatste betaling voor het abonnement is mislukt. Stripe probeert het de komende dagen opnieuw; werk de kaart bij om het betaalde abonnement te houden.",
  openPortal: "Abonnement beheren",
  portalFailed: "Het klantportaal van Stripe kon niet worden geopend. Probeer het opnieuw.",
  choose: "Betaal voor elk lid van de workspace, de eigenaar inbegrepen. Stripe rekent de belasting erbij als je betaalt.",
  checkoutCompleted: "Bedankt voor je betaling. Het betaalde abonnement staat hier zodra Stripe de betaling bevestigt; laad de pagina zo opnieuw.",
  pay: { month: "Maandelijks betalen", year: "Jaarlijks betalen" },
  checkoutFailed: "Stripe Checkout kon niet worden geopend. Probeer het opnieuw.",
};

export function planTextsFor(acceptLanguage: string | null): PlanTexts {
  return browserLanguageOf(acceptLanguage ?? undefined) === "nl" ? dutch : english;
}
