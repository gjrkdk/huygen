import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { calendarGuide } from "../lib/calendar-guide";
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
    expect(calendarLinkTextsFor("en").whatToDo).toBe(
      "Share the calendar again at your calendar service. If the link stays the same, it works again by itself. If the service gives a new link, add that one and remove this one.",
    );
    expect(calendarLinkTextsFor("nl").stoppedWorkingSince).toBe("Werkt niet meer sinds");
    expect(calendarLinkTextsFor("nl").whatToDo).toBe(
      "Deel de agenda opnieuw bij je agendadienst. Blijft de link hetzelfde, dan werkt hij vanzelf weer. Geeft de dienst een nieuwe link, voeg die dan toe en verwijder deze.",
    );
  });

  it("say on the time page that a link stopped working and where to see what to do", () => {
    expect(calendarLinkTextsFor("en").stoppedWorking).toBe("This calendar link stopped working, so Huygen suggests no hours from it:");
    expect(calendarLinkTextsFor("en").seeProfile).toBe("See what you can do on your profile.");
    expect(calendarLinkTextsFor("nl").stoppedWorking).toBe("Deze agendalink werkt niet meer, dus Huygen stelt er geen uren uit voor:");
    expect(calendarLinkTextsFor("nl").seeProfile).toBe("Bekijk op je profiel wat je kunt doen.");
  });

  it("say why a link is refused, and nothing for an answer without a known reason", () => {
    expect(calendarLinkRefusalOf({ reason: "already_added" }, calendarLinkTextsFor("nl"))).toBe("Je hebt deze link al eerder toegevoegd.");
    expect(calendarLinkRefusalOf({ reason: "not_public" }, calendarLinkTextsFor("en"))).toBe("Huygen does not read links to a private network.");
    for (const body of [null, "no", {}, { reason: "toString" }]) expect(calendarLinkRefusalOf(body, calendarLinkTextsFor("en"))).toBeNull();
  });

  it("point to a guide that is in the repository", () => {
    const repository = "https://github.com/gjrkdk/huygen/blob/main/";
    expect(calendarGuide.startsWith(repository)).toBe(true);

    const guide = readFileSync(join(import.meta.dirname, "../../..", calendarGuide.slice(repository.length)), "utf8");
    expect(guide).toMatch(/^# Connect a calendar\n/);
  });
});
