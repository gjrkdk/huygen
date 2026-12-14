import { createTransport } from "nodemailer";
import type { Email, EmailTransport } from "@huygen/domain";

export interface SmtpOptions {
  host: string;
  port: number;
  auth: { user: string; pass: string } | null;
  sendingAddress: string;
}

function messageOf(email: Email) {
  return {
    from: email.from.name ? { name: email.from.name, address: email.from.address } : email.from.address,
    ...(email.replyTo ? { replyTo: email.replyTo } : {}),
    to: email.to,
    subject: email.subject,
    text: email.text,
    attachments: email.attachments.map(({ filename, contentType, content }) => ({ filename, contentType, content: Buffer.from(content) })),
  };
}

export function smtpEmailTransport({ host, port, auth, sendingAddress }: SmtpOptions): EmailTransport {
  const transporter = createTransport({
    host,
    port,
    ...(auth ? { auth } : {}),
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  });
  return {
    sendingAddress,
    async send(email) {
      await transporter.sendMail(messageOf(email));
    },
  };
}

export async function rawMessageOf(email: Email) {
  const { message } = await createTransport({ streamTransport: true, buffer: true }).sendMail(messageOf(email));
  return message as Buffer;
}
