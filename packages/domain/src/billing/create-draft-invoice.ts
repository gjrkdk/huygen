import { randomUUID } from "node:crypto";
import { inWorkspace, type Database } from "@huygen/db";
import { todayInUtc } from "../calendar-date";
import { recordAudit } from "../audit/record-audit";
import { isCalendarDate } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { invoiceRoundingOf } from "../identity/invoice-rounding";
import { defaultVatRateOf } from "../identity/workspace-settings";
import { InvalidInput, rejectInvalid } from "../invalid-input";
import { languageOfClient, lockClientAgainstCurrencyChange, taxTreatmentOfClient } from "../tracking/client";
import { uninvoicedTimeEntries } from "../tracking/invoiceable-time";
import { isUuid } from "../tracking/project";
import { withDatesThatApply } from "./get-invoice";
import { auditValuesOf, draftInvoice, identified } from "./invoice";
import { validatedToday } from "./invoice-dates";
import { NothingToInvoice } from "./invoice-errors";
import { loadInvoice, saveInvoice } from "./invoice-store";

export interface NewDraftInvoice {
  clientId: string;
  from: string;
  to: string;
}

const noClient = "Choose a client.";

function validated({ clientId, from, to }: NewDraftInvoice) {
  const fromIsDate = isCalendarDate(from);
  const toIsDate = isCalendarDate(to);
  rejectInvalid<keyof NewDraftInvoice>({
    clientId: isUuid(clientId) ? undefined : noClient,
    from: fromIsDate ? undefined : "Enter the first day of the period, such as 2026-11-01.",
    to: !toIsDate
      ? "Enter the last day of the period, such as 2026-11-30."
      : fromIsDate && to < from
        ? "The last day of the period cannot be before the first."
        : undefined,
  });
  return { clientId, period: { from, to } };
}

export async function createDraftInvoice(database: Database, actor: Actor, input: NewDraftInvoice, today = todayInUtc()) {
  const { clientId, period } = validated(input);
  validatedToday(today);

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const client = await lockClientAgainstCurrencyChange(transaction, actor.workspaceId, clientId);
    if (!client) throw new InvalidInput<keyof NewDraftInvoice>({ clientId: noClient });
    const entries = await uninvoicedTimeEntries(transaction, actor.workspaceId, client.id, period);
    if (entries.length === 0) throw new NothingToInvoice();
    const draft = draftInvoice(
      { id: client.id, name: client.name },
      period,
      entries,
      await defaultVatRateOf(transaction, actor.workspaceId),
      await invoiceRoundingOf(transaction, actor.workspaceId),
      await taxTreatmentOfClient(transaction, actor.workspaceId, client.id),
      await languageOfClient(transaction, actor.workspaceId, client.id),
      client.currency,
    );
    const invoice = identified(draft, randomUUID);
    await saveInvoice(transaction, actor, invoice);
    await recordAudit(transaction, actor, {
      action: "invoice.draft_created",
      subjectId: invoice.id,
      before: null,
      after: auditValuesOf(invoice),
    });
    return withDatesThatApply(transaction, actor.workspaceId, (await loadInvoice(transaction, actor.workspaceId, invoice.id))!, today);
  });
}
