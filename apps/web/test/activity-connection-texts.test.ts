import { describe, expect, it } from "vitest";
import { activityConnectionTextsFor, cameBackFromActivityConnection } from "../lib/activity-connection-texts";

describe("the texts around connecting GitHub and Linear for suggestions", () => {
  it("are in Dutch for a Dutch browser and in English otherwise", () => {
    expect(activityConnectionTextsFor("nl-NL,nl;q=0.9").providers.github.connect).toBe("GitHub koppelen");
    expect(activityConnectionTextsFor("nl-NL,nl;q=0.9").providers.linear.connect).toBe("Linear koppelen");
    expect(activityConnectionTextsFor("de-DE").providers.linear.connect).toBe("Connect Linear");
    expect(activityConnectionTextsFor(null).problem).toBeUndefined();
  });

  it("say what went wrong coming back from the provider, and only for the connection", () => {
    const problemOf = (provider: string, error: string, language = "en") => activityConnectionTextsFor(language, { provider, error }).problem;

    expect(problemOf("github-activity", "account_already_linked_to_different_user")).toBe("This GitHub account is already connected to another Huygen account.");
    expect(problemOf("linear-activity", "account_already_linked_to_different_user")).toBe("This Linear account is already connected to another Huygen account.");
    expect(problemOf("github-activity", "access_denied", "nl")).toBe("GitHub heeft Huygen geen toegang gegeven.");
    expect(problemOf("linear-activity", "state_mismatch")).toBe("Connecting Linear did not work. Try again.");
    expect(problemOf("github", "access_denied")).toBeUndefined();
    expect(cameBackFromActivityConnection("linear-activity")).toBe(true);
    expect(cameBackFromActivityConnection("toString")).toBe(false);
  });
});
