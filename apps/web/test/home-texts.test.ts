import { describe, expect, it } from "vitest";
import { homeTextsFor } from "../lib/home-texts";

describe("the texts of the home page", () => {
  it("are in Dutch for a browser that prefers Dutch and in English otherwise", () => {
    expect(homeTextsFor("nl-NL,nl;q=0.9,en;q=0.8").title).toBe("Huygen: tijdregistratie en facturatie");
    expect(homeTextsFor("en-GB,nl;q=0.5").title).toBe("Huygen: time tracking and invoicing");
    expect(homeTextsFor("de-DE").title).toBe("Huygen: time tracking and invoicing");
    expect(homeTextsFor(null).title).toBe("Huygen: time tracking and invoicing");
  });
});
