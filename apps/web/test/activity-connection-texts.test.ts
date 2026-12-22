import { describe, expect, it } from "vitest";
import { activityConnectionTextsFor } from "../lib/activity-connection-texts";

describe("the texts around connecting GitHub for suggestions", () => {
  it("are in Dutch for a Dutch browser and in English otherwise", () => {
    expect(activityConnectionTextsFor("nl-NL,nl;q=0.9").connect).toBe("GitHub koppelen");
    expect(activityConnectionTextsFor("de-DE").connect).toBe("Connect GitHub");
    expect(activityConnectionTextsFor(null).problem).toBeUndefined();
  });

  it("say what went wrong coming back from GitHub, and only for the connection", () => {
    const provider = "github-activity";

    expect(activityConnectionTextsFor("en", { provider, error: "account_already_linked_to_different_user" }).problem).toBe(
      "This GitHub account is already connected to another Huygen account.",
    );
    expect(activityConnectionTextsFor("nl", { provider, error: "access_denied" }).problem).toBe("GitHub heeft Huygen geen toegang gegeven.");
    expect(activityConnectionTextsFor("en", { provider, error: "state_mismatch" }).problem).toBe("Connecting GitHub did not work. Try again.");
    expect(activityConnectionTextsFor("en", { provider: "github", error: "access_denied" }).problem).toBeUndefined();
  });
});
