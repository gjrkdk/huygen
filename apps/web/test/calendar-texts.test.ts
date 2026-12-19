import { describe, expect, it } from "vitest";
import { calendarTextsFor } from "../lib/calendar-texts";

describe("the texts around the calendar", () => {
  it("are in Dutch for a Dutch browser and in English otherwise", () => {
    expect(calendarTextsFor("nl-NL,nl;q=0.9").approve).toBe("Goedkeuren");
    expect(calendarTextsFor("de-DE").approve).toBe("Approve");
    expect(calendarTextsFor("nl").approveAll).toBe("Alles met een project goedkeuren");
    expect(calendarTextsFor("en").approveAll).toBe("Approve all with a project");
    expect(calendarTextsFor(null).problem).toBeUndefined();
  });

  it("say what went wrong coming back from Google, and that it did not work for another problem", () => {
    expect(calendarTextsFor("en", "email_does_not_match").problem).toMatch(/^This Google account has another email address/);
    expect(calendarTextsFor("nl", "access_denied").problem).toBe("Google heeft Huygen geen toegang tot je agenda gegeven.");
    expect(calendarTextsFor("en", "state_mismatch").problem).toBe("Connecting your Google calendar did not work. Try again.");
  });
});
