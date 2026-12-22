import { describe, expect, it } from "vitest";
import { machineTextsFor } from "../lib/machine-texts";

describe("the texts around machines", () => {
  it("are in Dutch for a Dutch browser and in English otherwise", () => {
    expect(machineTextsFor("nl-NL,nl;q=0.9").typesPrompts).toBe("Ik typ de prompts op deze machine zelf");
    expect(machineTextsFor("de-DE").typesPrompts).toBe("I type the prompts on this machine myself");
    expect(machineTextsFor(null).typesPrompts).toBe("I type the prompts on this machine myself");
  });
});
