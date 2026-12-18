import type { Email, EmailTransport } from "./email-transport";

export interface FakeEmailOptions {
  sendingAddress?: string;
  refusedRecipients?: string[];
  dailyLimit?: number | null;
}

export function fakeEmailTransport({ sendingAddress = "invoices@huygen.example", refusedRecipients = [], dailyLimit = null }: FakeEmailOptions = {}) {
  const refused = new Set(refusedRecipients.map((address) => address.toLowerCase()));
  const sent: Email[] = [];
  let failure: Error | null = null;

  const transport: EmailTransport = {
    sendingAddress,
    dailyLimit,
    async send(email) {
      if (failure) throw failure;
      const refusedRecipient = email.to.find((address) => refused.has(address.toLowerCase()));
      if (refusedRecipient) throw new Error(`550 Mailbox unavailable: ${refusedRecipient}`);
      sent.push(email);
    },
  };

  return {
    ...transport,
    sentEmails: () => [...sent],
    failWith: (error: Error | null) => {
      failure = error;
    },
  };
}

export type FakeEmailTransport = ReturnType<typeof fakeEmailTransport>;
