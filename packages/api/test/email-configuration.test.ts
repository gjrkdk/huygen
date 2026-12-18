import { mkdtemp, readdir, readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Email } from "@huygen/domain";
import { SMTPServer } from "smtp-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { emailTransportFrom } from "../src/email-configuration";

const pdf = new TextEncoder().encode("%PDF-1.7 the stored invoice");

const email: Email = {
  from: { name: "Gent Studio BV", address: "invoices@huygen.example" },
  replyTo: "billing@gentstudio.example",
  to: ["finance@antwerpen.example", "ap@antwerpen.example"],
  subject: "Invoice 2026-0001 from Gent Studio BV",
  text: "Hello,\n\nPlease find attached invoice 2026-0001.",
  attachments: [{ filename: "invoice-2026-0001.pdf", contentType: "application/pdf", content: pdf }],
};

const unfolded = (raw: string) => raw.replace(/\r\n/g, "\n");

const base64Lines = (raw: string) => raw.replace(/\r?\n/g, "");

describe("emailTransportFrom", () => {
  it("gives no transport without configuration", () => {
    expect(emailTransportFrom({})).toBeNull();
  });

  it("refuses a transport it does not know", () => {
    expect(() => emailTransportFrom({ EMAIL_TRANSPORT: "sendgrid" })).toThrow(
      'EMAIL_TRANSPORT is "sendgrid"; leave it out, set it to "smtp", or to "fake" for development and tests.',
    );
  });

  it("reads the optional daily limit, and has none when it is left out", () => {
    const smtp = { EMAIL_TRANSPORT: "smtp", SMTP_HOST: "smtp.example.com", EMAIL_FROM: "a@b.example" };
    expect(emailTransportFrom(smtp)!.dailyLimit ?? null).toBeNull();
    expect(emailTransportFrom({ ...smtp, EMAIL_DAILY_LIMIT: " 25 " })!.dailyLimit).toBe(25);
    expect(emailTransportFrom({ EMAIL_TRANSPORT: "fake", EMAIL_DAILY_LIMIT: "3" })!.dailyLimit).toBe(3);
    expect(emailTransportFrom({ EMAIL_TRANSPORT: "fake", EMAIL_DAILY_LIMIT: "" })!.dailyLimit ?? null).toBeNull();
  });

  it("refuses a daily limit that is not a whole number above zero", () => {
    for (const EMAIL_DAILY_LIMIT of ["0", "-1", "2.5", "many"]) {
      expect(() => emailTransportFrom({ EMAIL_TRANSPORT: "fake", EMAIL_DAILY_LIMIT })).toThrow("EMAIL_DAILY_LIMIT needs a whole number above zero.");
    }
  });

  it("names the variables SMTP needs", () => {
    expect(() => emailTransportFrom({ EMAIL_TRANSPORT: "smtp", SMTP_HOST: "smtp.example.com" })).toThrow(
      "EMAIL_TRANSPORT is smtp, so SMTP_HOST and EMAIL_FROM need to be set.",
    );
    expect(() => emailTransportFrom({ EMAIL_TRANSPORT: "smtp", SMTP_HOST: "smtp.example.com", EMAIL_FROM: "a@b.example", SMTP_PORT: "port" })).toThrow(
      "SMTP_PORT needs a port number from 1 to 65535.",
    );
    expect(() => emailTransportFrom({ EMAIL_TRANSPORT: "smtp", SMTP_HOST: "smtp.example.com", EMAIL_FROM: "a@b.example", SMTP_USER: "user" })).toThrow(
      "SMTP_USER and SMTP_PASSWORD go together: set both, or neither.",
    );
  });

  describe("smtp", () => {
    const received: { from: string | false; to: string[]; raw: string; user: string | undefined }[] = [];
    let refuse = false;
    const server = new SMTPServer({
      authOptional: true,
      allowInsecureAuth: true,
      disabledCommands: ["STARTTLS"],
      onAuth(auth, _session, callback) {
        if (auth.username === "huygen" && auth.password === "secret") callback(null, { user: auth.username });
        else callback(new Error("Invalid username or password"));
      },
      onData(stream, session, callback) {
        const chunks: Buffer[] = [];
        stream.on("data", (chunk: Buffer) => chunks.push(chunk));
        stream.on("end", () => {
          if (refuse) return callback(new Error("Message rejected as spam"));
          received.push({
            from: session.envelope.mailFrom && session.envelope.mailFrom.address,
            to: session.envelope.rcptTo.map(({ address }) => address),
            raw: Buffer.concat(chunks).toString("utf8"),
            user: session.user as string | undefined,
          });
          callback();
        });
      },
    });
    let port = 0;

    beforeAll(async () => {
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      port = (server.server.address() as AddressInfo).port;
    });
    afterAll(() => new Promise<void>((resolve) => server.close(resolve)));

    const smtp = () =>
      emailTransportFrom({
        EMAIL_TRANSPORT: "smtp",
        SMTP_HOST: "127.0.0.1",
        SMTP_PORT: String(port),
        SMTP_USER: "huygen",
        SMTP_PASSWORD: "secret",
        EMAIL_FROM: "invoices@huygen.example",
      })!;

    it("sends the email over SMTP with its sender, reply address, recipients, subject, text and attachment", async () => {
      const transport = smtp();
      expect(transport.sendingAddress).toBe("invoices@huygen.example");

      await transport.send(email);

      const [message] = received;
      expect(message).toMatchObject({ from: "invoices@huygen.example", to: email.to, user: "huygen" });
      const raw = unfolded(message!.raw);
      expect(raw).toContain("From: Gent Studio BV <invoices@huygen.example>");
      expect(raw).toContain("Reply-To: billing@gentstudio.example");
      expect(raw).toContain("To: finance@antwerpen.example, ap@antwerpen.example");
      expect(raw).toContain("Subject: Invoice 2026-0001 from Gent Studio BV");
      expect(raw).toContain("Please find attached invoice 2026-0001.");
      expect(raw).toContain("Content-Type: application/pdf; name=invoice-2026-0001.pdf");
      expect(base64Lines(raw)).toContain(Buffer.from(pdf).toString("base64"));
    });

    it("fails with the server's reason when the server refuses the email", async () => {
      refuse = true;
      try {
        await expect(smtp().send(email)).rejects.toThrow("Message rejected as spam");
      } finally {
        refuse = false;
      }
    });

    it("fails when the server cannot be reached", async () => {
      const transport = emailTransportFrom({ EMAIL_TRANSPORT: "smtp", SMTP_HOST: "127.0.0.1", SMTP_PORT: "1", EMAIL_FROM: "invoices@huygen.example" })!;

      await expect(transport.send(email)).rejects.toThrow(/ECONNREFUSED/);
    });
  });

  describe("fake", () => {
    it("sends nothing, keeps what it would have sent in the outbox as a message file, and refuses the recipients it is told", async () => {
      const outbox = await mkdtemp(join(tmpdir(), "huygen-outbox-"));
      const transport = emailTransportFrom({
        EMAIL_TRANSPORT: "fake",
        EMAIL_FROM: "invoices@huygen.example",
        EMAIL_FAKE_OUTBOX: outbox,
        EMAIL_FAKE_REFUSED_RECIPIENTS: "refused@example.com, bounced@example.com",
      })!;

      await transport.send(email);
      await expect(transport.send({ ...email, to: ["bounced@example.com"] })).rejects.toThrow("550 Mailbox unavailable: bounced@example.com");

      const files = await readdir(outbox);
      expect(files).toHaveLength(1);
      expect(files[0]).toMatch(/\.eml$/);
      const raw = unfolded(await readFile(join(outbox, files[0]!), "utf8"));
      expect(raw).toContain("From: Gent Studio BV <invoices@huygen.example>");
      expect(raw).toContain("Reply-To: billing@gentstudio.example");
      expect(base64Lines(raw)).toContain(Buffer.from(pdf).toString("base64"));
    });

    it("has a sending address of its own when none is set", () => {
      expect(emailTransportFrom({ EMAIL_TRANSPORT: "fake" })!.sendingAddress).toBe("invoices@huygen.example");
    });
  });
});
