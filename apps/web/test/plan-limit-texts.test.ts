import { describe, expect, it } from "vitest";
import { browserLanguagesOf, planLimitTextsFor } from "../lib/plan-limit-texts";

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

describe("the texts of a read only workspace", () => {
  const aboveBoth = {
    excesses: [
      { limit: "members" as const, count: 3 },
      { limit: "clients" as const, count: 4 },
    ],
    canUpgrade: true,
  };

  it("say why and what the owner can do, in English", () => {
    const texts = planLimitTextsFor(["en"]);

    expect(texts.readOnly(aboveBoth)).toBe(
      "This workspace is read only, because it is above the free plan: 3 members, where the free plan has one, and 4 clients, where the free plan has at most 2.",
    );
    expect(texts.readOnlyRemedy(aboveBoth)).toBe("To make changes again, upgrade to the paid plan or remove members and delete clients.");
    expect(texts.readOnlyRemedy({ excesses: [{ limit: "clients", count: 3 }], canUpgrade: false })).toBe(
      "The owner of the workspace can make changes possible again by upgrading to the paid plan or deleting clients.",
    );
    expect(texts.readOnlyRemedy({ excesses: [{ limit: "clients", count: 3 }], canUpgrade: true })).toBe(
      "To make changes again, upgrade to the paid plan or delete clients.",
    );
  });

  it("say why and what the owner can do, in Dutch", () => {
    const texts = planLimitTextsFor(["nl"]);

    expect(texts.readOnly({ excesses: [{ limit: "members", count: 2 }], canUpgrade: false })).toBe(
      "Deze workspace is alleen-lezen, omdat hij boven het gratis abonnement zit: 2 leden, waar het gratis abonnement er één heeft.",
    );
    expect(texts.readOnlyRemedy({ excesses: [{ limit: "members", count: 2 }], canUpgrade: false })).toBe(
      "De eigenaar van de workspace kan wijzigen weer mogelijk maken door over te stappen op het betaalde abonnement of leden te verwijderen.",
    );
    expect(texts.readOnlyRemedy({ excesses: [{ limit: "clients", count: 3 }], canUpgrade: true })).toBe(
      "Stap over op het betaalde abonnement of verwijder klanten om weer te kunnen wijzigen.",
    );
    expect(texts.readOnlyRemedy({ ...aboveBoth, canUpgrade: false })).toBe(
      "De eigenaar van de workspace kan wijzigen weer mogelijk maken door over te stappen op het betaalde abonnement of leden en klanten te verwijderen.",
    );
  });

  it("follow the languages of the browser", () => {
    expect(browserLanguagesOf("nl-BE,nl;q=0.9,en;q=0.8")).toEqual(["nl-BE", "nl", "en"]);
    expect(browserLanguagesOf(null)).toEqual([""]);
  });
});
