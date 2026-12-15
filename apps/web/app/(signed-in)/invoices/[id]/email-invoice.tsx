"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import { localDateOf } from "@/lib/local-date";
import { emailPreviewText } from "./email-preview-text";

export interface InvoiceEmailShown {
  recipients: string[];
  from: { name: string | null; address: string };
  replyTo: string | null;
  subject: string;
  text: string;
  attachments: string[];
}

const unexpectedFailure = "The email could not be sent. Try again.";

function addressesFrom(text: string) {
  return text.split(/[\s,;]+/).filter((address) => address !== "");
}

function senderOf({ name, address }: InvoiceEmailShown["from"]) {
  return name ? `${name} <${address}>` : address;
}

export function EmailInvoice({ invoiceId, email }: { invoiceId: string; email: InvoiceEmailShown }) {
  const router = useRouter();
  const problem = useFormProblem(["recipients", "extraLine"] as const);
  const [recipients, setRecipients] = useState(email.recipients.join("\n"));
  const [extraLine, setExtraLine] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string[] | null>(null);
  const noRecipient = addressesFrom(recipients).length === 0;

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const chosen = addressesFrom(recipients);
    setSubmitting(true);
    setSentTo(null);
    problem.clear();
    try {
      const response = await browserClient().v1.invoices[":id"].email.$post({
        param: { id: invoiceId },
        query: { today: localDateOf(new Date()) },
        json: { recipients: chosen, extraLine },
      });
      if (response.status === 201) {
        setSentTo(chosen);
        setRecipients(email.recipients.join("\n"));
        setExtraLine("");
        router.refresh();
      } else {
        await problem.report(response, unexpectedFailure);
      }
    } catch {
      problem.fail(unexpectedFailure);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section aria-label="Email" className="flex flex-col gap-3 border-t border-stone-200 pt-6">
      <h2 className="text-lg font-semibold tracking-tight">Send by email</h2>
      <form onSubmit={send} className="flex flex-col gap-3">
        <div className="flex flex-col gap-1 text-sm">
          <label className="flex flex-col gap-1 font-medium">
            Recipients
            <textarea
              name="recipients"
              rows={2}
              autoComplete="off"
              value={recipients}
              onChange={(event) => setRecipients(event.target.value)}
              {...problem.describedBy("recipients")}
              className="rounded-md border border-stone-300 bg-white px-3 py-2 font-normal aria-invalid:border-red-700"
            />
          </label>
          <p className="text-stone-600">
            One per line, or separated by commas. A change here is for this email only; the client&apos;s addresses stay as they are.
          </p>
          {problem.fieldError("recipients")}
        </div>
        <dl aria-label="Email preview" className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-stone-600">From</dt>
          <dd>{senderOf(email.from)}</dd>
          {email.replyTo && (
            <>
              <dt className="text-stone-600">Reply to</dt>
              <dd>{email.replyTo}</dd>
            </>
          )}
          <dt className="text-stone-600">Subject</dt>
          <dd>{email.subject}</dd>
          <dt className="text-stone-600">Attachments</dt>
          <dd>{email.attachments.join(", ")}</dd>
        </dl>
        <div aria-label="Email text" className="whitespace-pre-line rounded-md border border-stone-200 bg-stone-50 px-3 py-2 text-sm">
          {emailPreviewText(email.text, extraLine)}
        </div>
        <div className="flex flex-col gap-1 text-sm">
          <label className="flex flex-col gap-1 font-medium">
            Extra line (optional)
            <input
              name="extraLine"
              value={extraLine}
              onChange={(event) => setExtraLine(event.target.value)}
              autoComplete="off"
              {...problem.describedBy("extraLine")}
              className="rounded-md border border-stone-300 bg-white px-3 py-2 font-normal aria-invalid:border-red-700"
            />
          </label>
          <p className="text-stone-600">Added to the text as its own paragraph, before the closing.</p>
          {problem.fieldError("extraLine")}
        </div>
        {problem.formError}
        {sentTo && (
          <p role="status" className="text-sm text-stone-700">
            Sent to {sentTo.join(", ")}.
          </p>
        )}
        <div>
          <button
            type="submit"
            disabled={submitting || noRecipient}
            className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
          >
            Send email
          </button>
        </div>
        {noRecipient && <p className="text-xs text-stone-500">Add a recipient to send the email.</p>}
      </form>
    </section>
  );
}
