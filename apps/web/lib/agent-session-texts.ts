import { browserLanguageOf } from "@huygen/api";

const english = {
  heading: "Agent time",
  total: "Total",
  sideBySide: "Sessions ran side by side. Each counts in full.",
  branch: "branch",
  to: "to",
  prompt: "prompt",
  prompts: "prompts",
  on: "on",
  endedWithoutStop: "Ended without a stop, or still at work. Counted until the last sign of life.",
  places: "Projects of this session",
  noProject: "No project chosen",
  chooseProject: "Choose project",
  changeProject: "Change project",
  saveProject: "Save project",
  cancel: "Cancel",
  chooseFailed: "The project could not be saved. Try again.",
  atGitHub: "At GitHub while the agent worked",
  delete: "Delete",
  deleteExplanation: "Everything reported of this session is deleted, also its work on other days.",
  deleteForGood: "Yes, delete session",
  keep: "Keep session",
  deleteFailed: "The session could not be deleted. Try again.",
  loadFailed: "Huygen could not load your agent sessions. Try again later.",
  weekExplanation: "How long agents worked in this week. It is not part of the hours.",
  project: "Project",
  withoutProject: "Without a project",
  weekLoadFailed: "Huygen could not load the agent time. Try again later.",
};

export type AgentSessionTexts = typeof english;

const dutch: AgentSessionTexts = {
  heading: "Agenttijd",
  total: "Totaal",
  sideBySide: "Er liepen sessies naast elkaar. Elke sessie telt volledig mee.",
  branch: "branch",
  to: "tot",
  prompt: "prompt",
  prompts: "prompts",
  on: "op",
  endedWithoutStop: "Geëindigd zonder stop, of nog bezig. Geteld tot het laatste levensteken.",
  places: "Projecten van deze sessie",
  noProject: "Geen project gekozen",
  chooseProject: "Project kiezen",
  changeProject: "Project wijzigen",
  saveProject: "Project opslaan",
  cancel: "Annuleren",
  chooseFailed: "Het project kon niet worden opgeslagen. Probeer het opnieuw.",
  atGitHub: "Bij GitHub terwijl de agent werkte",
  delete: "Verwijderen",
  deleteExplanation: "Alles wat over deze sessie is gemeld wordt verwijderd, ook het werk op andere dagen.",
  deleteForGood: "Ja, sessie verwijderen",
  keep: "Sessie behouden",
  deleteFailed: "De sessie kon niet worden verwijderd. Probeer het opnieuw.",
  loadFailed: "Huygen kon je agentsessies niet laden. Probeer het later opnieuw.",
  weekExplanation: "Hoe lang agents in deze week werkten. Het telt niet mee in de uren.",
  project: "Project",
  withoutProject: "Zonder project",
  weekLoadFailed: "Huygen kon de agenttijd niet laden. Probeer het later opnieuw.",
};

export function agentSessionTextsFor(acceptLanguage: string | null): AgentSessionTexts {
  return browserLanguageOf(acceptLanguage ?? undefined) === "nl" ? dutch : english;
}
