import { inWorkspace, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { isCalendarDate } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { defaultVatRateOf } from "../identity/workspace-settings";
import { InvalidInput, rejectInvalid } from "../invalid-input";
import { findClient } from "../tracking/client";
import { uninvoicedTimeEntries } from "../tracking/invoiceable-time";
import { isUuid } from "../tracking/project";
import { draftInvoice, type DraftInvoice } from "./invoice";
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

function auditValuesOf(invoice: DraftInvoice) {
  return {
    clientId: invoice.client.id,
    period: invoice.period,
    lines: invoice.lines.map(({ project, minutes, rate, amount, vatRate, entries }) => ({
      projectId: project.id,
      minutes,
      rate,
      amount,
      vatRate,
      timeEntryIds: entries.map((entry) => entry.id),
    })),
    totals: invoice.totals,
  };
}

export async function createDraftInvoice(database: Database, actor: Actor, input: NewDraftInvoice) {
  const { clientId, period } = validated(input);

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const client = await findClient(transaction, actor.workspaceId, clientId);
    if (!client) throw new InvalidInput<keyof NewDraftInvoice>({ clientId: noClient });
    const entries = await uninvoicedTimeEntries(transaction, actor.workspaceId, client.id, period);
    if (entries.length === 0) throw new NothingToInvoice();
    const draft = draftInvoice(client, period, entries, await defaultVatRateOf(transaction, actor.workspaceId));
    const invoiceId = await saveInvoice(transaction, actor.workspaceId, draft);
    await recordAudit(transaction, actor, {
      action: "invoice.draft_created",
      subjectId: invoiceId,
      before: null,
      after: auditValuesOf(draft),
    });
    return (await loadInvoice(transaction, actor.workspaceId, invoiceId))!;
  });
}
