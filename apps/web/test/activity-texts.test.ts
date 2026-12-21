import { describe, expect, it } from "vitest";
import { activityTextsFor } from "../lib/activity-texts";

describe("the texts around activity suggestions", () => {
  it("are in Dutch for a Dutch browser and in English otherwise", () => {
    expect(activityTextsFor("nl-NL,nl;q=0.9").suggested).toBe("Voorgesteld uit je activiteit");
    expect(activityTextsFor("de-DE").suggested).toBe("Suggested from your activity");
    expect(activityTextsFor(null).suggested).toBe("Suggested from your activity");
  });
});
