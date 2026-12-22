import { browserLanguageOf } from "@huygen/api";

const sources = { github: "GitHub", linear: "Linear" };

const english = {
  suggested: "Suggested from your activity",
  moments: "What this rests on",
  madeWithAgent: "made with an agent",
  loadFailed: "Huygen could not suggest hours from your activity. Try again later.",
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
  },
};

export type ActivityTexts = typeof english;

const dutch: ActivityTexts = {
  suggested: "Voorgesteld uit je activiteit",
  moments: "Waar dit op rust",
  madeWithAgent: "met een agent gemaakt",
  loadFailed: "Huygen kon geen uren uit je activiteit voorstellen. Probeer het later opnieuw.",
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
  },
};

export function activityTextsFor(acceptLanguage: string | null): ActivityTexts {
  return browserLanguageOf(acceptLanguage ?? undefined) === "nl" ? dutch : english;
}
