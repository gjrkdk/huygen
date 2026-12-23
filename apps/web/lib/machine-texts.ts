import { browserLanguageOf } from "@huygen/api";

const english = {
  heading: "Machines",
  explanation:
    "Add each computer or server where a coding agent works for you, so it can report when its sessions run and in which repository. Only you see your machines.",
  typesPrompts: "I type the prompts on this machine myself",
  typesPromptsExplanation: "Huygen then suggests hours from your prompts. Turn this off for a server that runs agents on its own.",
  doesNotTypePrompts: "I do not type the prompts on this machine myself",
  name: "Name of the machine",
  add: "Add machine",
  addFailed: "The machine could not be added. Try again.",
  tokenOf: "The token of",
  tokenShownOnce: "Copy this token now. Huygen shows it only this once. If you lose it, revoke the machine and add it again.",
  copied: "I copied the token",
  added: "Added",
  neverReported: "Nothing reported yet",
  lastReported: "Last reported",
  revoked: "Revoked",
  change: "Change",
  save: "Save",
  cancel: "Cancel",
  changeFailed: "The machine could not be changed. Try again.",
  revoke: "Revoke",
  revokeForGood: "Revoke for good",
  revokeExplanation: "Its token is deleted and it can report nothing anymore. What it reported stays.",
  revokeFailed: "The machine could not be revoked. Try again.",
  install: "Install the plugin for Claude Code",
  installSteps: {
    command: "On the machine, start Claude Code 2.1.275 or later and enter:",
    options: "Give the plugin these options when it asks for them:",
    address: "Address",
    token: "Token",
    tokenOfMachine: "the token Huygen showed when you added the machine",
    restart: "Then start Claude Code again.",
    server: "On a server without a person at the keyboard, install it from a shell:",
    variables: "Then set these environment variables for the process that starts Claude Code:",
  },
  dateLocale: "en-GB",
};

export type MachineTexts = typeof english;

const dutch: MachineTexts = {
  heading: "Machines",
  explanation:
    "Voeg elke computer of server toe waar een coding agent voor je werkt, zodat die kan melden wanneer zijn sessies lopen en in welke repository. Alleen jij ziet je machines.",
  typesPrompts: "Ik typ de prompts op deze machine zelf",
  typesPromptsExplanation: "Huygen stelt dan uren voor uit je prompts. Zet dit uit voor een server die zelfstandig agents draait.",
  doesNotTypePrompts: "Ik typ de prompts op deze machine niet zelf",
  name: "Naam van de machine",
  add: "Machine toevoegen",
  addFailed: "De machine kon niet worden toegevoegd. Probeer het opnieuw.",
  tokenOf: "Het token van",
  tokenShownOnce: "Kopieer dit token nu. Huygen laat het alleen deze ene keer zien. Ben je het kwijt, trek de machine dan in en voeg haar opnieuw toe.",
  copied: "Ik heb het token gekopieerd",
  added: "Toegevoegd op",
  neverReported: "Nog niets gemeld",
  lastReported: "Laatst gemeld op",
  revoked: "Ingetrokken op",
  change: "Wijzigen",
  save: "Opslaan",
  cancel: "Annuleren",
  changeFailed: "De machine kon niet worden gewijzigd. Probeer het opnieuw.",
  revoke: "Intrekken",
  revokeForGood: "Definitief intrekken",
  revokeExplanation: "Het token wordt verwijderd en de machine kan niets meer melden. Wat zij meldde blijft staan.",
  revokeFailed: "De machine kon niet worden ingetrokken. Probeer het opnieuw.",
  install: "De plugin voor Claude Code installeren",
  installSteps: {
    command: "Start Claude Code 2.1.275 of nieuwer op de machine en voer in:",
    options: "Geef de plugin deze opties wanneer hij erom vraagt:",
    address: "Adres",
    token: "Token",
    tokenOfMachine: "het token dat Huygen toonde toen je de machine toevoegde",
    restart: "Start Claude Code daarna opnieuw.",
    server: "Op een server zonder iemand achter het toetsenbord installeer je hem vanuit een shell:",
    variables: "Stel daarna deze omgevingsvariabelen in voor het proces dat Claude Code start:",
  },
  dateLocale: "nl-NL",
};

export function machineTextsFor(acceptLanguage: string | null): MachineTexts {
  return browserLanguageOf(acceptLanguage ?? undefined) === "nl" ? dutch : english;
}
