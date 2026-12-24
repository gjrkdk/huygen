export type FreePlanLimit = "members" | "clients" | "peppol";

export interface PlanLimitRefusal {
  limit: FreePlanLimit;
  canUpgrade: boolean;
}

export type CountedFreePlanLimit = "members" | "clients";

export interface ReadOnlyRefusal {
  excesses: { limit: CountedFreePlanLimit; count: number }[];
  canUpgrade: boolean;
}

function joinedPerLimit({ excesses }: ReadOnlyRefusal, words: Record<CountedFreePlanLimit, string>, and: string) {
  return excesses.map(({ limit }) => words[limit]).join(and);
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
  readOnly: (refusal: ReadOnlyRefusal) =>
    `This workspace is read only, because it is above the free plan: ${refusal.excesses
      .map(({ limit, count }) => (limit === "members" ? `${count} members, where the free plan has one` : `${count} clients, where the free plan has at most 2`))
      .join(", and ")}.`,
  readOnlyRemedy: (refusal: ReadOnlyRefusal) =>
    refusal.canUpgrade
      ? `To make changes again, upgrade to the paid plan or ${joinedPerLimit(refusal, { members: "remove members", clients: "delete clients" }, " and ")}.`
      : `The owner of the workspace can make changes possible again by upgrading to the paid plan or ${joinedPerLimit(refusal, { members: "removing members", clients: "deleting clients" }, " and ")}.`,
  readOnlyReading: "Everyone can still read and export everything.",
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
  readOnly: (refusal) =>
    `Deze workspace is alleen-lezen, omdat hij boven het gratis abonnement zit: ${refusal.excesses
      .map(({ limit, count }) =>
        limit === "members" ? `${count} leden, waar het gratis abonnement er één heeft` : `${count} klanten, waar het gratis abonnement er maximaal 2 heeft`,
      )
      .join(", en ")}.`,
  readOnlyRemedy: (refusal) =>
    refusal.canUpgrade
      ? `Stap over op het betaalde abonnement of verwijder ${joinedPerLimit(refusal, { members: "leden", clients: "klanten" }, " en ")} om weer te kunnen wijzigen.`
      : `De eigenaar van de workspace kan wijzigen weer mogelijk maken door over te stappen op het betaalde abonnement of ${joinedPerLimit(refusal, { members: "leden", clients: "klanten" }, " en ")} te verwijderen.`,
  readOnlyReading: "Iedereen kan alles nog bekijken en exporteren.",
};

const huygenLanguages = ["en", "nl", "de", "fr"];

export function browserLanguagesOf(acceptLanguage: string | null) {
  return (acceptLanguage ?? "").split(",").map((range) => range.split(";")[0]!.trim());
}

export function planLimitTextsFor(browserLanguages: readonly string[]): PlanLimitTexts {
  const preferred = browserLanguages.map((tag) => tag.toLowerCase().split("-")[0]).find((language) => huygenLanguages.includes(language ?? ""));
  return preferred === "nl" ? dutch : english;
}
