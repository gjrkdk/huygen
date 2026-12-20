import { describe, expect, it } from "vitest";
import { planTextsFor } from "../lib/plan-texts";

const until = new Date("2027-01-18T14:30:00Z");

describe("the texts of the plan", () => {
  it("are in English unless the browser prefers Dutch", () => {
    expect(planTextsFor("de-DE,en;q=0.5").title).toBe("Plan");
    expect(planTextsFor(null).title).toBe("Plan");
    expect(planTextsFor("nl-NL,nl;q=0.9,en;q=0.8").title).toBe("Abonnement");
    expect(planTextsFor("en;q=0.9,nl;q=0.8").title).toBe("Plan");
  });

  it("name the plan and the days of free access left, in English", () => {
    const texts = planTextsFor("en");

    expect(texts.planName.paid).toBe("Paid plan");
    expect(texts.planName.free).toBe("Free plan");
    expect(texts.freeAccess({ daysOfFreeAccessLeft: 30, freeAccessUntil: until })).toBe("30 days of free access left, until 18 January 2027.");
    expect(texts.freeAccess({ daysOfFreeAccessLeft: 1, freeAccessUntil: until })).toBe("1 day of free access left, until 18 January 2027.");
    expect(texts.freeAccess({ daysOfFreeAccessLeft: 0, freeAccessUntil: until })).toBe("Free access ended on 18 January 2027.");
  });

  it("name the plan and the days of free access left, in Dutch", () => {
    const texts = planTextsFor("nl");

    expect(texts.planName.paid).toBe("Betaald abonnement");
    expect(texts.planName.free).toBe("Gratis abonnement");
    expect(texts.freeAccess({ daysOfFreeAccessLeft: 30, freeAccessUntil: until })).toBe("Nog 30 dagen gratis toegang, tot 18 januari 2027.");
    expect(texts.freeAccess({ daysOfFreeAccessLeft: 1, freeAccessUntil: until })).toBe("Nog 1 dag gratis toegang, tot 18 januari 2027.");
    expect(texts.freeAccess({ daysOfFreeAccessLeft: 0, freeAccessUntil: until })).toBe("De gratis toegang is afgelopen op 18 januari 2027.");
  });
});

const paying = {
  interval: "year" as const,
  quantity: 4,
  currentPeriodEnd: new Date("2027-12-19T15:00:00Z"),
  pricePerMember: { amount: 9000, currency: "EUR" },
};

describe("the texts of what the workspace pays", () => {
  it("give the interval, the price, the members that count and the next payment, in English", () => {
    const texts = planTextsFor("en");

    expect(texts.price(paying)).toBe("€90.00 per member per year, plus tax.");
    expect(texts.price({ ...paying, interval: "month", pricePerMember: { amount: 900, currency: "USD" } })).toBe("US$9.00 per member per month, plus tax.");
    expect(texts.members(paying)).toBe("4 members count, owner included.");
    expect(texts.members({ ...paying, quantity: 1 })).toBe("1 member counts, the owner.");
    expect(texts.nextPayment(paying)).toBe("Next payment on 19 December 2027.");
    expect(texts.pay.month).toBe("Pay monthly");
    expect(texts.pay.year).toBe("Pay yearly");
    expect(texts.checkoutCompleted).toBe("Thank you for paying. The paid plan shows here as soon as Stripe confirms the payment; reload the page in a moment.");
  });

  it("give the interval, the price, the members that count and the next payment, in Dutch", () => {
    const texts = planTextsFor("nl");

    expect(texts.price(paying)).toBe("€\u00a090,00 per lid per jaar, exclusief belasting.");
    expect(texts.price({ ...paying, interval: "month" })).toBe("€\u00a090,00 per lid per maand, exclusief belasting.");
    expect(texts.members(paying)).toBe("4 leden tellen mee, de eigenaar inbegrepen.");
    expect(texts.members({ ...paying, quantity: 1 })).toBe("1 lid telt mee, de eigenaar.");
    expect(texts.nextPayment(paying)).toBe("Volgende betaling op 19 december 2027.");
    expect(texts.pay.month).toBe("Maandelijks betalen");
    expect(texts.pay.year).toBe("Jaarlijks betalen");
    expect(texts.checkoutCompleted).toBe("Bedankt voor je betaling. Het betaalde abonnement staat hier zodra Stripe de betaling bevestigt; laad de pagina zo opnieuw.");
  });
});


describe("the texts of managing the subscription", () => {
  it("give the end date, the failed payment and the portal, in English", () => {
    const texts = planTextsFor("en");

    expect(texts.endsOn({ cancelAt: new Date("2027-12-19T15:00:00Z") })).toBe("The paid plan ends on 19 December 2027. After that the workspace has the free plan.");
    expect(texts.paymentFailed).toBe("The last payment for the plan failed. Stripe tries again in the coming days; update the card to keep the paid plan.");
    expect(texts.openPortal).toBe("Manage the subscription");
    expect(texts.portalFailed).toBe("The Stripe customer portal could not be opened. Try again.");
  });

  it("give the end date, the failed payment and the portal, in Dutch", () => {
    const texts = planTextsFor("nl");

    expect(texts.endsOn({ cancelAt: new Date("2027-12-19T15:00:00Z") })).toBe("Het betaalde abonnement loopt af op 19 december 2027. Daarna heeft de workspace het gratis abonnement.");
    expect(texts.paymentFailed).toBe("De laatste betaling voor het abonnement is mislukt. Stripe probeert het de komende dagen opnieuw; werk de kaart bij om het betaalde abonnement te houden.");
    expect(texts.openPortal).toBe("Abonnement beheren");
    expect(texts.portalFailed).toBe("Het klantportaal van Stripe kon niet worden geopend. Probeer het opnieuw.");
  });
});
