import { describe, expect, it } from "vitest";
import { planLimitTextsFor } from "../lib/plan-limit-texts";

describe("the texts of a free plan limit", () => {
  it("are in English unless the browser prefers Dutch", () => {
    expect(planLimitTextsFor(["nl-NL", "en"]).planLink).toBe("Bekijk het abonnement");
    expect(planLimitTextsFor(["de-DE", "nl"]).planLink).toBe("See the plan");
    expect(planLimitTextsFor(["es", "nl-BE"]).planLink).toBe("Bekijk het abonnement");
    expect(planLimitTextsFor([]).planLink).toBe("See the plan");
  });

  it("name the limit and who can upgrade, in English", () => {
    const { refusal } = planLimitTextsFor(["en"]);

    expect(refusal({ limit: "clients", canUpgrade: true })).toBe(
      "The free plan has at most 2 clients. Adding another client needs the paid plan, which you can upgrade to.",
    );
    expect(refusal({ limit: "members", canUpgrade: false })).toBe(
      "The free plan has one member, the owner. Inviting a colleague needs the paid plan, which the owner of the workspace can upgrade to.",
    );
    expect(refusal({ limit: "peppol", canUpgrade: true })).toBe(
      "The free plan does not send invoices over Peppol. Sending over Peppol needs the paid plan, which you can upgrade to.",
    );
  });

  it("name the limit and who can upgrade, in Dutch", () => {
    const { refusal } = planLimitTextsFor(["nl"]);

    expect(refusal({ limit: "clients", canUpgrade: true })).toBe(
      "Het gratis abonnement heeft maximaal 2 klanten. Voor nog een klant is het betaalde abonnement nodig, waarop je kunt overstappen.",
    );
    expect(refusal({ limit: "members", canUpgrade: false })).toBe(
      "Het gratis abonnement heeft één lid, de eigenaar. Voor het uitnodigen van een collega is het betaalde abonnement nodig, waarop de eigenaar van de workspace kan overstappen.",
    );
    expect(refusal({ limit: "peppol", canUpgrade: true })).toBe(
      "Het gratis abonnement verstuurt geen facturen via Peppol. Daarvoor is het betaalde abonnement nodig, waarop je kunt overstappen.",
    );
  });
});
