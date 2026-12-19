import { browserLanguageOf, linkedFromTheProfileOnly, providerNames as names, signInProviders, type SignInProvider } from "@huygen/api";

const english = {
  or: "or",
  waysToSignIn: "Ways to sign in",
  password: "Password",
  setPassword: "To sign in with a password too, set one through",
  forgotPassword: "Forgot your password?",
  continueWith: (name: string) => `Continue with ${name}`,
  unreachable: (name: string) => `Huygen could not start signing in with ${name}. Try again.`,
  link: (name: string) => `Link ${name}`,
  unlink: (name: string) => `Unlink ${name}`,
  unlinkFailed: (name: string) => `${name} could not be unlinked. Try again.`,
  failed: (name: string) => `Signing in with ${name} did not work. Try again.`,
  problems: (name: string) => ({
    signup_disabled: `No Huygen account uses this ${name} address yet. Sign up first.`,
    account_not_linked: `An account with this email address exists, but its address is not confirmed yet. Confirm it through the link we emailed, then sign in with ${name}.`,
    sign_up_closed: "Sign up is closed on this server. Ask someone in a workspace to invite you.",
    invitation_for_another_address: `This invitation is for another email address. Use the ${name} account of the address it was sent to.`,
    invitation_closed: "This invitation is no longer open. Ask for a new invitation.",
    terms_not_agreed: "Agree to the terms and the privacy statement to sign up.",
    email_does_not_match: `This ${name} account has another email address than your Huygen account. Link the ${name} account of the same address.`,
    account_already_linked_to_different_user: `This ${name} account is already linked to another Huygen account.`,
  }),
  linkFromTheProfile: (name: string) =>
    `An account with this email address exists already. Sign in to it first, then link ${name} from your profile.`,
};

const dutch: typeof english = {
  or: "of",
  waysToSignIn: "Manieren om in te loggen",
  password: "Wachtwoord",
  setPassword: "Wil je ook met een wachtwoord inloggen, stel er dan een in via",
  forgotPassword: "Wachtwoord vergeten?",
  continueWith: (name) => `Doorgaan met ${name}`,
  unreachable: (name) => `Huygen kon het inloggen met ${name} niet starten. Probeer het opnieuw.`,
  link: (name) => `${name} koppelen`,
  unlink: (name) => `${name} ontkoppelen`,
  unlinkFailed: (name) => `${name} kon niet worden ontkoppeld. Probeer het opnieuw.`,
  failed: (name) => `Inloggen met ${name} is niet gelukt. Probeer het opnieuw.`,
  problems: (name) => ({
    signup_disabled: `Er is nog geen account bij Huygen met dit ${name}-adres. Meld je eerst aan.`,
    account_not_linked: `Er bestaat een account met dit e-mailadres, maar het adres is nog niet bevestigd. Bevestig het via de link die we mailden en log daarna in met ${name}.`,
    sign_up_closed: "Aanmelden is gesloten op deze server. Vraag iemand in een workspace om je uit te nodigen.",
    invitation_for_another_address: `Deze uitnodiging is voor een ander e-mailadres. Gebruik het ${name}-account van het adres waar hij naartoe is gestuurd.`,
    invitation_closed: "Deze uitnodiging is niet meer geldig. Vraag om een nieuwe uitnodiging.",
    terms_not_agreed: "Ga akkoord met de voorwaarden en de privacyverklaring om je aan te melden.",
    email_does_not_match: `Dit ${name}-account heeft een ander e-mailadres dan je account bij Huygen. Koppel het ${name}-account van hetzelfde adres.`,
    account_already_linked_to_different_user: `Dit ${name}-account is al gekoppeld aan een ander account bij Huygen.`,
  }),
  linkFromTheProfile: (name) => `Er bestaat al een account met dit e-mailadres. Log daar eerst op in en koppel ${name} daarna vanuit je profiel.`,
};

type PerProvider = Record<SignInProvider, string>;

export interface SignInProviderTexts {
  or: string;
  waysToSignIn: string;
  methods: Record<"password" | SignInProvider, string>;
  setPassword: string;
  forgotPassword: string;
  continueWith: PerProvider;
  unreachable: PerProvider;
  link: PerProvider;
  unlink: PerProvider;
  unlinkFailed: PerProvider;
  problem?: string | undefined;
}

export interface CameBack {
  provider?: string | string[] | undefined;
  error?: string | string[] | undefined;
}

function perProvider(text: (name: string) => string): PerProvider {
  return Object.fromEntries(signInProviders.map((provider) => [provider, text(names[provider])])) as PerProvider;
}

function providerOf(provider: CameBack["provider"]): SignInProvider {
  return signInProviders.find((known) => known === provider) ?? "google";
}

function problemOf(texts: typeof english, { provider, error }: CameBack) {
  if (typeof error !== "string") return undefined;
  const from = providerOf(provider);
  const name = names[from];
  if (error === "account_not_linked" && linkedFromTheProfileOnly.includes(from)) return texts.linkFromTheProfile(name);
  const problems = texts.problems(name);
  return Object.hasOwn(problems, error) ? problems[error as keyof typeof problems] : texts.failed(name);
}

export function signInProviderTextsFor(acceptLanguage: string | null, cameBack: CameBack): SignInProviderTexts {
  const texts = browserLanguageOf(acceptLanguage ?? undefined) === "nl" ? dutch : english;
  return {
    or: texts.or,
    waysToSignIn: texts.waysToSignIn,
    methods: { password: texts.password, ...names },
    setPassword: texts.setPassword,
    forgotPassword: texts.forgotPassword,
    continueWith: perProvider(texts.continueWith),
    unreachable: perProvider(texts.unreachable),
    link: perProvider(texts.link),
    unlink: perProvider(texts.unlink),
    unlinkFailed: perProvider(texts.unlinkFailed),
    problem: problemOf(texts, cameBack),
  };
}
