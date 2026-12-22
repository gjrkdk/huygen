import { describe, expect, it } from "vitest";
import { agentSessionTextsFor } from "../lib/agent-session-texts";

describe("the texts around agent sessions", () => {
  it("are in Dutch for a Dutch browser and in English otherwise", () => {
    expect(agentSessionTextsFor("nl-NL,nl;q=0.9").heading).toBe("Agenttijd");
    expect(agentSessionTextsFor("de-DE").heading).toBe("Agent time");
    expect(agentSessionTextsFor(null).heading).toBe("Agent time");
  });
});
