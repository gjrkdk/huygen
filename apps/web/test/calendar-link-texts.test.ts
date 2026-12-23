import { describe, expect, it } from "vitest";
import { calendarLinkRefusalOf } from "../lib/calendar-link-refusal";
import { calendarLinkTextsFor } from "../lib/calendar-link-texts";

describe("the texts around calendar links", () => {
  it("are in Dutch for a Dutch browser and in English otherwise", () => {
    expect(calendarLinkTextsFor("nl-NL,nl;q=0.9").add).toBe("Agendalink toevoegen");
    expect(calendarLinkTextsFor("de-DE").add).toBe("Add calendar link");
    expect(calendarLinkTextsFor(null).add).toBe("Add calendar link");
  });

  it("say that a link stopped working and what the user can do", () => {
    expect(calendarLinkTextsFor("en").stoppedWorkingSince).toBe("Stopped working since");
    expect(calendarLinkTextsFor("en").whatToDo).toMatch(/Share the calendar again.*remove the link/);
    expect(calendarLinkTextsFor("nl").stoppedWorkingSince).toBe("Werkt niet meer sinds");
    expect(calendarLinkTextsFor("nl").whatToDo).toMatch(/Deel de agenda opnieuw.*verwijder de link/);
  });

  it("say why a link is refused, and nothing for an answer without a known reason", () => {
    expect(calendarLinkRefusalOf({ reason: "already_added" }, calendarLinkTextsFor("nl"))).toBe("Je hebt deze link al eerder toegevoegd.");
    expect(calendarLinkRefusalOf({ reason: "not_public" }, calendarLinkTextsFor("en"))).toBe("Huygen does not read links to a private network.");
    for (const body of [null, "no", {}, { reason: "toString" }]) expect(calendarLinkRefusalOf(body, calendarLinkTextsFor("en"))).toBeNull();
  });
});
