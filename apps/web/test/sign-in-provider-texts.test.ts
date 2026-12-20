import { describe, expect, it } from "vitest";
import { signInProviderTextsFor } from "../lib/sign-in-provider-texts";

describe("the texts around signing in with Google and Microsoft", () => {
  it("are in Dutch for a Dutch browser and in English otherwise", () => {
    expect(signInProviderTextsFor("nl-NL,nl;q=0.9", {}).continueWith).toEqual({ google: "Doorgaan met Google", microsoft: "Doorgaan met Microsoft" });
    expect(signInProviderTextsFor("de-DE", {}).continueWith).toEqual({ google: "Continue with Google", microsoft: "Continue with Microsoft" });
    expect(signInProviderTextsFor(null, {}).problem).toBeUndefined();
  });

  it("say what went wrong for a known problem of the provider, and that it did not work for another", () => {
    expect(signInProviderTextsFor("en", { error: "signup_disabled" }).problem).toBe("No Huygen account uses this Google address yet. Sign up first.");
    expect(signInProviderTextsFor("nl", { error: "signup_disabled", provider: "microsoft" }).problem).toBe(
      "Er is nog geen account bij Huygen met dit Microsoft-adres. Meld je eerst aan.",
    );
    expect(signInProviderTextsFor("en", { error: "state_mismatch", provider: "microsoft" }).problem).toBe(
      "Signing in with Microsoft did not work. Try again.",
    );
    expect(signInProviderTextsFor("en", { error: "toString", provider: "toString" }).problem).toBe("Signing in with Google did not work. Try again.");
  });

  it("tell someone whose address already has an account to sign in first and link Microsoft from the profile", () => {
    expect(signInProviderTextsFor("en", { error: "account_not_linked", provider: "microsoft" }).problem).toBe(
      "An account with this email address exists already. Sign in to it first, then link Microsoft from your profile.",
    );
    expect(signInProviderTextsFor("nl", { error: "account_not_linked", provider: "microsoft" }).problem).toBe(
      "Er bestaat al een account met dit e-mailadres. Log daar eerst op in en koppel Microsoft daarna vanuit je profiel.",
    );
    expect(signInProviderTextsFor("en", { error: "account_not_linked", provider: "google" }).problem).toBe(
      "An account with this email address exists, but its address is not confirmed yet. Confirm it through the link we emailed, then sign in with Google.",
    );
  });
});
