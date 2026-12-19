export type FreePlanLimit = "members" | "clients" | "peppol";

export interface PlanLimitRefusal {
  limit: FreePlanLimit;
  canUpgrade: boolean;
}

const english = {
  planLink: "See the plan",
  refusal: ({ limit, canUpgrade }: PlanLimitRefusal) =>
    `${
      {
        members: "The free plan has one member, the owner. Inviting a colleague needs the paid plan",
        clients: "The free plan has at most 2 clients. Adding another client needs the paid plan",
        peppol: "The free plan does not send invoices over Peppol. Sending over Peppol needs the paid plan",
      }[limit]
    }, which ${canUpgrade ? "you can" : "the owner of the workspace can"} upgrade to.`,
};

export type PlanLimitTexts = typeof english;

const dutch: PlanLimitTexts = {
  planLink: "Bekijk het abonnement",
  refusal: ({ limit, canUpgrade }) =>
    `${
      {
        members: "Het gratis abonnement heeft één lid, de eigenaar. Voor het uitnodigen van een collega is het betaalde abonnement nodig",
        clients: "Het gratis abonnement heeft maximaal 2 klanten. Voor nog een klant is het betaalde abonnement nodig",
        peppol: "Het gratis abonnement verstuurt geen facturen via Peppol. Daarvoor is het betaalde abonnement nodig",
      }[limit]
    }, waarop ${canUpgrade ? "je kunt" : "de eigenaar van de workspace kan"} overstappen.`,
};

const invoiceLanguages = ["en", "nl", "de", "fr"];

export function planLimitTextsFor(browserLanguages: readonly string[]): PlanLimitTexts {
  const preferred = browserLanguages.map((tag) => tag.toLowerCase().split("-")[0]).find((language) => invoiceLanguages.includes(language ?? ""));
  return preferred === "nl" ? dutch : english;
}
