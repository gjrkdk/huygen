import { describe, expect, it } from "vitest";
import { googleTextsFor } from "../lib/google-texts";

describe("the texts around Google", () => {
  it("are in Dutch for a Dutch browser and in English otherwise", () => {
    expect(googleTextsFor("nl-NL,nl;q=0.9", undefined).continueWithGoogle).toBe("Doorgaan met Google");
    expect(googleTextsFor("de-DE", undefined).continueWithGoogle).toBe("Continue with Google");
    expect(googleTextsFor(null, undefined).problem).toBeUndefined();
  });

  it("say what went wrong for a known problem, and that it did not work for another", () => {
    expect(googleTextsFor("en", "signup_disabled").problem).toBe("No Huygen account uses this Google address yet. Sign up first.");
    expect(googleTextsFor("nl", "signup_disabled").problem).toBe("Er is nog geen account bij Huygen met dit Google-adres. Meld je eerst aan.");
    expect(googleTextsFor("en", "state_mismatch").problem).toBe("Signing in with Google did not work. Try again.");
    expect(googleTextsFor("en", "toString").problem).toBe("Signing in with Google did not work. Try again.");
  });
});
