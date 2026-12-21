import { describe, expect, it } from "vitest";
import { signInProviderTextsFor } from "../lib/sign-in-provider-texts";

describe("the texts around signing in with Google, Microsoft and GitHub", () => {
  it("are in Dutch for a Dutch browser and in English otherwise", () => {
    expect(signInProviderTextsFor("nl-NL,nl;q=0.9", {}).continueWith).toEqual({
      google: "Doorgaan met Google",
      microsoft: "Doorgaan met Microsoft",
      github: "Doorgaan met GitHub",
    });
    expect(signInProviderTextsFor("de-DE", {}).continueWith).toEqual({
      google: "Continue with Google",
      microsoft: "Continue with Microsoft",
      github: "Continue with GitHub",
    });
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

  it("tell someone whose address already has an account to sign in first and link GitHub from the profile", () => {
    expect(signInProviderTextsFor("en", { error: "account_not_linked", provider: "github" }).problem).toBe(
      "An account with this email address exists already. Sign in to it first, then link GitHub from your profile.",
    );
  });

  it("tell someone without a verified address at GitHub to verify one first", () => {
    expect(signInProviderTextsFor("en", { error: "email_not_verified", provider: "github" }).problem).toBe(
      "Your GitHub account has no verified email address. Verify one at GitHub, then try again.",
    );
    expect(signInProviderTextsFor("nl", { error: "email_not_verified", provider: "github" }).problem).toBe(
      "Je GitHub-account heeft geen geverifieerd e-mailadres. Verifieer er een bij GitHub en probeer het daarna opnieuw.",
    );
  });

  it("say that signing in did not work when GitHub could not give the account", () => {
    expect(signInProviderTextsFor("en", { error: "unable_to_get_user_info", provider: "github" }).problem).toBe(
      "Signing in with GitHub did not work. Try again.",
    );
  });

  it("tell someone whose GitHub account is linked to another Huygen account", () => {
    expect(signInProviderTextsFor("en", { error: "account_already_linked_to_different_user", provider: "github" }).problem).toBe(
      "This GitHub account is already linked to another Huygen account.",
    );
  });
});
