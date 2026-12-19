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
