export interface EmailAttachment {
  filename: string;
  contentType: string;
  content: Uint8Array;
}

export interface Email {
  from: { name: string | null; address: string };
  replyTo: string | null;
  to: string[];
  subject: string;
  text: string;
  attachments: EmailAttachment[];
}

export interface EmailTransport {
  sendingAddress: string;
  dailyLimit?: number | null;
  send(email: Email): Promise<void>;
}
