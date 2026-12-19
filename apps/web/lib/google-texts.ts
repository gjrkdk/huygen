import { browserLanguageOf } from "@huygen/api";

const english = {
  continueWithGoogle: "Continue with Google",
  or: "or",
  unreachable: "Huygen could not start signing in with Google. Try again.",
  waysToSignIn: "Ways to sign in",
  methods: { password: "Password", google: "Google" },
  setPassword: "To sign in with a password too, set one through",
  forgotPassword: "Forgot your password?",
  linkGoogle: "Link Google",
  unlinkGoogle: "Unlink Google",
  unlinkFailed: "Google could not be unlinked. Try again.",
  failed: "Signing in with Google did not work. Try again.",
  problems: {
    signup_disabled: "No Huygen account uses this Google address yet. Sign up first.",
    account_not_linked:
      "An account with this email address exists, but its address is not confirmed yet. Confirm it through the link we emailed, then sign in with Google.",
    sign_up_closed: "Sign up is closed on this server. Ask someone in a workspace to invite you.",
    invitation_for_another_address: "This invitation is for another email address. Use the Google account of the address it was sent to.",
    invitation_closed: "This invitation is no longer open. Ask for a new invitation.",
    terms_not_agreed: "Agree to the terms and the privacy statement to sign up.",
    email_does_not_match: "This Google account has another email address than your Huygen account. Link the Google account of the same address.",
    account_already_linked_to_different_user: "This Google account is already linked to another Huygen account.",
  },
};

export type GoogleTexts = Omit<typeof english, "problems" | "failed"> & { problem?: string | undefined };

const dutch: typeof english = {
  continueWithGoogle: "Doorgaan met Google",
  or: "of",
  unreachable: "Huygen kon het inloggen met Google niet starten. Probeer het opnieuw.",
  waysToSignIn: "Manieren om in te loggen",
  methods: { password: "Wachtwoord", google: "Google" },
  setPassword: "Wil je ook met een wachtwoord inloggen, stel er dan een in via",
  forgotPassword: "Wachtwoord vergeten?",
  linkGoogle: "Google koppelen",
  unlinkGoogle: "Google ontkoppelen",
  unlinkFailed: "Google kon niet worden ontkoppeld. Probeer het opnieuw.",
  failed: "Inloggen met Google is niet gelukt. Probeer het opnieuw.",
  problems: {
    signup_disabled: "Er is nog geen account bij Huygen met dit Google-adres. Meld je eerst aan.",
    account_not_linked:
      "Er bestaat een account met dit e-mailadres, maar het adres is nog niet bevestigd. Bevestig het via de link die we mailden en log daarna in met Google.",
    sign_up_closed: "Aanmelden is gesloten op deze server. Vraag iemand in een workspace om je uit te nodigen.",
    invitation_for_another_address: "Deze uitnodiging is voor een ander e-mailadres. Gebruik het Google-account van het adres waar hij naartoe is gestuurd.",
    invitation_closed: "Deze uitnodiging is niet meer geldig. Vraag om een nieuwe uitnodiging.",
    terms_not_agreed: "Ga akkoord met de voorwaarden en de privacyverklaring om je aan te melden.",
    email_does_not_match: "Dit Google-account heeft een ander e-mailadres dan je account bij Huygen. Koppel het Google-account van hetzelfde adres.",
    account_already_linked_to_different_user: "Dit Google-account is al gekoppeld aan een ander account bij Huygen.",
  },
};

export function googleTextsFor(acceptLanguage: string | null, error: string | string[] | undefined): GoogleTexts {
  const { problems, failed, ...texts } = browserLanguageOf(acceptLanguage ?? undefined) === "nl" ? dutch : english;
  const code = typeof error === "string" ? error : undefined;
  const problem = code === undefined ? undefined : Object.hasOwn(problems, code) ? problems[code as keyof typeof problems] : failed;
  return { ...texts, problem };
}
