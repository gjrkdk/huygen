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

  it("name the Google and the Microsoft calendar", () => {
    expect(calendarTextsFor("en").providers.microsoft.connect).toBe("Connect Microsoft calendar");
    expect(calendarTextsFor("nl").providers.microsoft.calendar).toBe("Microsoft-agenda");
    expect(calendarTextsFor("en").providers.google.calendar).toBe("Google calendar");
  });

  it("say what went wrong coming back from Google or Microsoft, and that it did not work for another problem", () => {
    expect(calendarTextsFor("en", { provider: "google-calendar", error: "email_does_not_match" }).problem).toEqual({
      provider: "google",
      text: expect.stringMatching(/^This Google account has another email address/),
    });
    expect(calendarTextsFor("nl", { provider: "microsoft-calendar", error: "access_denied" }).problem?.text).toBe(
      "Microsoft heeft Huygen geen toegang tot je agenda gegeven.",
    );
    expect(calendarTextsFor("en", { provider: "microsoft-calendar", error: "state_mismatch" }).problem?.text).toBe(
      "Connecting your Microsoft calendar did not work. Try again.",
    );
    expect(calendarTextsFor("en", { provider: "google", error: "access_denied" }).problem).toBeUndefined();
  });

  it("name disconnecting the Google and the Microsoft calendar", () => {
    expect(calendarTextsFor("en").providers.google.disconnect).toBe("Disconnect Google calendar");
    expect(calendarTextsFor("nl").providers.microsoft.disconnect).toBe("Microsoft-agenda ontkoppelen");
  });

  it("have no en or em dashes", () => {
    for (const language of ["en", "nl"]) {
      const texts = calendarTextsFor(language, { provider: "microsoft-calendar", error: "email_does_not_match" });
      expect(JSON.stringify(texts)).not.toMatch(/[\u2013\u2014]/);
    }
  });
});
