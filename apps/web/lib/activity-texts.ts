import { browserLanguageOf } from "@huygen/api";

const sources = { github: "GitHub", linear: "Linear" };

const english = {
  suggested: "Suggested from your activity",
  howLong: "How long did this take?",
  inBetween: "Did you work on this in between?",
  moments: "What this rests on",
  madeWithAgent: "made with an agent",
  loading: "Looking for hours to suggest from your activity. This can take a few seconds.",
  loadFailed: "Huygen could not suggest hours from your activity. Try again later.",
  sourcesUnavailable: {
    github: `Huygen could not read your activity at ${sources.github}, so it suggests no hours from there now. Try again later.`,
    linear: `Huygen could not read your activity at ${sources.linear}, so it suggests no hours from there now. Try again later.`,
  },
  neverSuggestFrom: "Never suggest from",
  neverSuggestFailed: "Huygen could not remember that. Try again.",
  neverSuggested: "Never suggested",
  neverSuggestedExplanation: "Huygen suggests no hours from your activity in these places in this workspace, and shows no agent sessions there.",
  suggestAgain: "Suggest again",
  suggestAgainFailed: "Huygen could not suggest this place again. Try again.",
  placeKinds: { repository: "Repository", linear_project: "Linear project", linear_team: "Linear team", folder: "Folder" },
  sources,
  kinds: {
    commit: "Commit",
    pull_request_opened: "Pull request opened",
    pull_request_merged: "Pull request merged",
    pull_request_closed: "Pull request closed",
    review: "Review",
    comment: "Comment",
    issue_opened: "Issue opened",
    issue_closed: "Issue closed",
    status_change: "Status changed",
    prompt: "Prompt",
  },
};

export type ActivityTexts = typeof english;

const dutch: ActivityTexts = {
  suggested: "Voorgesteld uit je activiteit",
  howLong: "Hoe lang duurde dit?",
  inBetween: "Heb je hier tussendoor aan gewerkt?",
  moments: "Waar dit op rust",
  madeWithAgent: "met een agent gemaakt",
  loading: "Huygen zoekt in je activiteit naar uren om voor te stellen. Dat kan een paar seconden duren.",
  loadFailed: "Huygen kon geen uren uit je activiteit voorstellen. Probeer het later opnieuw.",
  sourcesUnavailable: {
    github: `Huygen kon je activiteit bij ${sources.github} niet lezen en stelt daar nu geen uren uit voor. Probeer het later opnieuw.`,
    linear: `Huygen kon je activiteit bij ${sources.linear} niet lezen en stelt daar nu geen uren uit voor. Probeer het later opnieuw.`,
  },
  neverSuggestFrom: "Nooit voorstellen uit",
  neverSuggestFailed: "Huygen kon dit niet onthouden. Probeer het opnieuw.",
  neverSuggested: "Nooit voorgesteld",
  neverSuggestedExplanation: "Huygen stelt in deze workspace geen uren voor uit je activiteit op deze plekken en toont er geen agentsessies van.",
  suggestAgain: "Weer voorstellen",
  suggestAgainFailed: "Huygen kon deze plek niet weer voorstellen. Probeer het opnieuw.",
  placeKinds: { repository: "Repository", linear_project: "Linear-project", linear_team: "Linear-team", folder: "Map" },
  sources,
  kinds: {
    commit: "Commit",
    pull_request_opened: "Pull request geopend",
    pull_request_merged: "Pull request gemerged",
    pull_request_closed: "Pull request gesloten",
    review: "Review",
    comment: "Reactie",
    issue_opened: "Issue geopend",
    issue_closed: "Issue gesloten",
    status_change: "Status gewijzigd",
    prompt: "Prompt",
  },
};

export function activityTextsFor(acceptLanguage: string | null): ActivityTexts {
  return browserLanguageOf(acceptLanguage ?? undefined) === "nl" ? dutch : english;
}
