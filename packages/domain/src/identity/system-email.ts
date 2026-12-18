import type { Email, EmailTransport } from "../billing/email-transport";
import type { Language } from "../billing/language";

export interface SystemMessage {
  subject: string;
  text: string;
}

export interface SystemEmailSending {
  language: Language;
}

const systemSenderName = "Huygen";

export function systemEmail(transport: EmailTransport, to: string, { subject, text }: SystemMessage): Email {
  return { from: { name: systemSenderName, address: transport.sendingAddress }, replyTo: null, to: [to], subject, text, attachments: [] };
}
