import type { Language } from "../billing/language";
import type { SystemMessage } from "./system-email";

export interface PasswordResetRequest {
  email: string;
}

export interface PasswordResetSending {
  language: Language;
}

export interface NewPassword {
  token: string;
  password: string;
}

export const passwordResetLinkValidSeconds = 60 * 60;

export const passwordResetRequested = {
  message: "If an account uses this email address, we sent it a link to choose a new password. The link works for one hour.",
} as const;

export class PasswordResetNotSetUp extends Error {
  constructor() {
    super("Password reset is not set up on this server.");
  }
}

export class PasswordResetLinkInvalid extends Error {
  constructor() {
    super("This link to reset your password has expired or has already been used. Ask for a new link.");
  }
}

const messages: Record<Language, (link: string) => SystemMessage> = {
  en: (link) => ({
    subject: "Reset your Huygen password",
    text: [
      "Hello,",
      "",
      "Someone asked to reset the password of your Huygen account.",
      "",
      `Choose a new password: ${link}`,
      "",
      "The link works once, within one hour. If you did not ask for this, ignore this email and your password stays the same.",
    ].join("\n"),
  }),
  nl: (link) => ({
    subject: "Stel je wachtwoord voor Huygen opnieuw in",
    text: [
      "Hallo,",
      "",
      "Iemand heeft gevraagd het wachtwoord van je account bij Huygen opnieuw in te stellen.",
      "",
      `Kies een nieuw wachtwoord: ${link}`,
      "",
      "De link werkt één keer, binnen een uur. Heb je dit niet gevraagd, negeer deze e-mail dan; je wachtwoord blijft hetzelfde.",
    ].join("\n"),
  }),
  de: (link) => ({
    subject: "Setze dein Passwort für Huygen zurück",
    text: [
      "Hallo,",
      "",
      "jemand hat angefordert, das Passwort deines Kontos bei Huygen zurückzusetzen.",
      "",
      `Wähle ein neues Passwort: ${link}`,
      "",
      "Der Link funktioniert einmal, innerhalb einer Stunde. Wenn du das nicht angefordert hast, ignoriere diese E-Mail; dein Passwort bleibt unverändert.",
    ].join("\n"),
  }),
  fr: (link) => ({
    subject: "Réinitialisez votre mot de passe Huygen",
    text: [
      "Bonjour,",
      "",
      "Quelqu'un a demandé à réinitialiser le mot de passe de votre compte Huygen.",
      "",
      `Choisissez un nouveau mot de passe : ${link}`,
      "",
      "Le lien fonctionne une seule fois, pendant une heure. Si vous n'avez rien demandé, ignorez cet e-mail : votre mot de passe reste le même.",
    ].join("\n"),
  }),
};

export function passwordResetMessage(language: Language, appUrl: string, token: string) {
  return messages[language](`${appUrl}/reset-password/${token}`);
}
