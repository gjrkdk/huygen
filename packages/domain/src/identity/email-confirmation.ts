import type { Language } from "../billing/language";
import type { SystemMessage } from "./system-email";

export interface EmailConfirmationRequest {
  email: string;
}

export interface EmailConfirmation {
  token: string;
}

export const emailConfirmationLinkValidSeconds = 24 * 60 * 60;

export const emailConfirmationSent = {
  message: "We sent you an email with a link to confirm your address. Follow it within 24 hours to sign in to your new workspace.",
} as const;

export const emailConfirmationResent = {
  message: "If an account with this email address still needs confirming, we sent it a new link. The link works for 24 hours.",
} as const;

export class EmailNotConfirmed extends Error {
  constructor() {
    super("Confirm your email address before you sign in: follow the link in the email we sent you, or send the link again.");
  }
}

export class EmailConfirmationLinkInvalid extends Error {
  constructor() {
    super("This link to confirm your email address has expired or is not valid. Sign in to send a new link.");
  }
}

export class EmailAlreadyConfirmed extends Error {
  constructor() {
    super("Your email address is already confirmed. Sign in to go to your workspace.");
  }
}

export class EmailConfirmationNotUsed extends Error {
  constructor() {
    super("This server does not confirm email addresses.");
  }
}

const messages: Record<Language, (link: string) => SystemMessage> = {
  en: (link) => ({
    subject: "Confirm your email address for Huygen",
    text: [
      "Hello,",
      "",
      "Someone signed up for Huygen with this email address.",
      "",
      `Confirm your address and sign in: ${link}`,
      "",
      "The link works for 24 hours. If you did not sign up, ignore this email and nobody can sign in with this address.",
    ].join("\n"),
  }),
  nl: (link) => ({
    subject: "Bevestig je e-mailadres voor Huygen",
    text: [
      "Hallo,",
      "",
      "Iemand heeft zich met dit e-mailadres aangemeld bij Huygen.",
      "",
      `Bevestig je adres en log in: ${link}`,
      "",
      "De link werkt 24 uur. Heb je je niet aangemeld, negeer deze e-mail dan; niemand kan met dit adres inloggen.",
    ].join("\n"),
  }),
  de: (link) => ({
    subject: "Bestätige deine E-Mail-Adresse für Huygen",
    text: [
      "Hallo,",
      "",
      "jemand hat sich mit dieser E-Mail-Adresse bei Huygen registriert.",
      "",
      `Bestätige deine Adresse und melde dich an: ${link}`,
      "",
      "Der Link funktioniert 24 Stunden lang. Wenn du dich nicht registriert hast, ignoriere diese E-Mail; niemand kann sich mit dieser Adresse anmelden.",
    ].join("\n"),
  }),
  fr: (link) => ({
    subject: "Confirmez votre adresse e-mail pour Huygen",
    text: [
      "Bonjour,",
      "",
      "Quelqu'un s'est inscrit sur Huygen avec cette adresse e-mail.",
      "",
      `Confirmez votre adresse et connectez-vous : ${link}`,
      "",
      "Le lien fonctionne pendant 24 heures. Si vous ne vous êtes pas inscrit, ignorez cet e-mail : personne ne pourra se connecter avec cette adresse.",
    ].join("\n"),
  }),
};

export function emailConfirmationMessage(language: Language, appUrl: string, token: string) {
  return messages[language](`${appUrl}/confirm-email/${token}`);
}
